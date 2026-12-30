import type { RuntimeContext } from '../../types/runtime';
import type { ControllerRegistry } from '../../types/services';
import type { AppState, StoreDispatchers } from '../../types/state';
import { setDomProperty, setReadoutText } from '../../core/lib/dom_updates';
import { programTarget, assemble, AssemblyError, type ProgramTarget } from './assembler';
import { ProgramMap, displayAddress, exportSourceMap, moveBreakpoints } from './lib/program_map';
import { ProgramListing } from './ui/program_listing';
import { boards, knownRunner } from '../overview/lib/catalog';
import { instructionClockLimit } from '../sim/services/program_clock';
import type { SourceRun, SourcePoint } from '../sim/runtime/machine_protocol';
import type { WorkerSimulator } from '../sim/runtime/worker_simulator';
import { readGameBoyFrame } from '../gameboy/lib/board';
import { paintGameBoyLcd } from '../gameboy/lib/lcd';

const el = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const button = (id: string) => el<HTMLButtonElement>(id);
type EditorStore = Pick<StoreDispatchers, 'setCycleState' | 'setUiCyclesPendingState' | 'setApple2DisplayHiresState'>;
interface Draft { text: string; stops: Set<number> }

function save(name: string, data: string | Uint8Array) {
  const blob = new Blob([typeof data === 'string' ? data : Uint8Array.from(data)], {
    type: typeof data === 'string' ? 'text/plain;charset=utf-8' : 'application/octet-stream'
  });
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

/** Bind editor state to the committed machine, never to a pending picker
 * selection. Drafts, generated binaries and breakpoint lists stay local. */
export class MachineEditor {
  private events = new AbortController();
  private drafts = new Map<string, Draft>();
  private root = el('editorProgram');
  private listing = new ProgramListing(this.events.signal, line => this.toggle(line));
  private source = this.listing.source;
  private follow = el<HTMLInputElement>('programFollow');
  private status = el('programStatus');
  private load = button('programLoad');
  private next = button('programNext');
  private pcButton = button('programPC');
  private notice = button('sourceStop');
  private screen = document.querySelector<HTMLElement>('.screen-bezel')!;
  private home = document.createComment('System display');
  private lcd = el<HTMLCanvasElement>('programLCD');
  private pixels?: Uint8Array;
  private frame?: number;
  private machine?: WorkerSimulator;
  private target: ProgramTarget | null = null;
  private lines: string[] = [];
  private stops = new Set<number>();
  private addresses: number[] = [];
  private map?: ProgramMap;
  private installed?: ProgramMap;
  private hit?: SourcePoint;
  private stepped?: SourcePoint;
  private stepping = false;
  private reading?: ProgramMap;
  private lastRead = -Infinity;
  private lastCycle = -1;
  private loading = false;
  private sequence = 0;
  private ready = false;

  constructor(private runtime: RuntimeContext, private state: AppState, private app: ControllerRegistry,
              private store: EditorStore) {}

  initialize() {
    const options = { signal: this.events.signal };
    const click = (id: string, fn: () => void) => button(id).addEventListener('click', fn, options);
    click('programBuild', () => this.build());
    click('programLoad', () => { void this.install(); });
    click('programNext', () => { void this.nextInstruction(); });
    click('programClear', () => {
      this.stops.clear();
      this.breakpointsChanged();
    });
    click('programSample', () => {
      if (!this.target || this.source.value === this.target.sample) return;
      // Leave an undo record for replacing the user's draft with the example.
      this.source.focus();
      this.source.select();
      if (!document.execCommand('insertText', false, this.target.sample)) {
        this.source.value = this.target.sample;
        this.edit();
      }
      this.source.scrollTo(0, 0);
      this.build();
    });
    click('programFile', () => { if (this.target) save(this.target.fileName, this.source.value); });
    click('programBin', () => { if (this.map) save(button('programBin').innerText, this.map.image.bytes); });
    click('programDownloadMap', () => {
      if (this.map) save(button('programDownloadMap').innerText, exportSourceMap(this.map.image));
    });
    click('programAddress', () => {
      if (!this.map) return;
      const follow = el<HTMLInputElement>('memoryFollowPc');
      if (follow.checked) follow.click();
      el<HTMLInputElement>('memoryStart').value = '0x' + this.map.image.address.toString(16);
      this.app.shell.setActiveTab('memoryTab');
    });
    click('programSystem', () => this.app.shell.setActiveTab('ioTab'));
    click('programPC', () => this.reveal());
    click('sourceStop', () => {
      button('editorProgramBtn').click();
      this.app.shell.setActiveTab('editorTab');
      this.reveal();
    });
    this.follow.addEventListener('change', () => {
      if (this.follow.checked) this.reveal();
    }, options);
    this.source.addEventListener('paste', event => {
      if (this.source.readOnly || !event.clipboardData) return;
      const text = event.clipboardData.getData('text/plain').replace(/\r\n?/g, '\n');
      const { textLength, maxLength, selectionStart, selectionEnd } = this.source;
      // A truncated paste could still assemble and replace the running program.
      if (textLength - (selectionEnd - selectionStart) + text.length > maxLength) {
        event.preventDefault();
        this.source.setCustomValidity('Paste would exceed the ' + maxLength.toLocaleString('en-US') + '-character source limit.');
        this.source.reportValidity();
      }
    }, options);
    this.source.addEventListener('blur', () => this.source.setCustomValidity(''), options);
    this.source.addEventListener('input', () => {
      this.source.setCustomValidity('');
      this.edit();
    }, options);
    this.source.addEventListener('keydown', event => {
      if (event.isComposing) return;
      if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
        event.preventDefault();
        this.build();
      } else if (event.key === 'F10' && !event.shiftKey) {
        event.preventDefault();
        this.next.click();
      } else if (event.key === 'F9') {
        event.preventDefault();
        this.toggle(this.source.value.slice(0, this.source.selectionStart).split('\n').length);
      }
    }, options);
    el('editorTab').addEventListener('editor-mode', () => this.onTab(), options);
    this.ready = true;
    this.onTab();
  }

  dispose() {
    this.events.abort();
    this.sequence++;
    if (this.home.isConnected) this.home.replaceWith(this.screen);
  }

  loaded(id: string) {
    if (this.target) this.drafts.set(this.target.id, { text: this.source.value, stops: this.stops });
    this.sequence++;
    this.loading = false;
    this.source.readOnly = false;
    this.machine = this.runtime.sim as WorkerSimulator;
    this.stepping = false;
    this.installed = this.map = this.stepped = this.hit = undefined;
    this.frame = undefined;
    const target = this.target = programTarget(id);
    this.root.dataset.runner = id;
    this.root.dataset.loaded = this.root.dataset.stopped = 'false';
    this.root.querySelector<HTMLElement>('.program-grid')!.hidden = !target;
    this.root.querySelector<HTMLElement>('.program-guide')!.hidden = !target;
    el('programUnavailable').hidden = !!target;
    el('programMachine').textContent = boards[knownRunner(id)].name;
    el('programArchitecture').textContent = target?.label ?? '';
    for (const key of ['programBuild', 'programSample', 'programLoad']) button(key).disabled = !target;
    if (target) {
      const draft = this.drafts.get(id);
      this.stops = draft?.stops ?? new Set();
      this.source.value = draft?.text ?? target.sample;
      this.lines = this.source.value.split('\n');
      this.source.scrollTo(0, 0);
      el('programFile').textContent = target.fileName;
      el('programHelp').textContent = target.help;
      const name = target.fileName.replace(/\.[^.]+$/, '');
      el('programBin').textContent = name + '.bin';
      el('programDownloadMap').textContent = name + '.map';
      this.build();
    }
    this.onTab();
  }

  get visible() { return !!this.target && this.state.activeTab === 'editorTab' && !this.root.hidden; }
  get image() { return this.installed?.image; }
  get pcs(): number[] {
    if (!this.installed || this.runtime.sim !== this.machine) return [];
    const board = this.runtime.gameboy;
    if (board) return board.isProgram ? [board.sim.peek('debug_pc') >>> 0] : [];
    return this.machine?.programPCs ?? [];
  }
  get pc() { return (this.hit ?? this.stepped)?.address ?? this.pcs[0]; }
  private get mapped() { return !!this.map && this.map === this.installed && this.machine === this.runtime.sim; }
  get sourceMap() { return this.mapped && this.pcs.length ? this.installed : undefined; }
  get hasStops() { return this.mapped && this.addresses.length > 0; }

  sourceRun(instruction = false): SourceRun | undefined {
    if (instruction && this.mapped) {
      // Skip firmware, reset vectors and branch targets outside the source.
      return this.map!.stepTargets;
    }
    if (!this.hasStops) return;
    return { addresses: this.addresses, resume: !!this.hit };
  }

  accept(hit?: SourcePoint, instruction = false) {
    this.stepped = instruction && this.mapped ? hit : undefined;
    this.hit = this.mapped && hit && this.addresses.includes(hit.address) ? hit : undefined;
  }

  describeStop() {
    if (this.hit && this.installed) {
      const { address, core } = this.hit;
      const { image } = this.installed;
      const line = image.rows[this.installed.index(address)]?.line;
      return 'Breakpoint · ' + image.target.fileName + ' line ' + line + ' · ' +
        (this.pcs.length > 1 ? 'core ' + core + ' · ' : '') + '0x' + displayAddress(image, address);
    }
    return 'Source breakpoint';
  }

  reset() {
    this.hit = this.stepped = undefined;
    this.lastRead = -Infinity;
    this.lastCycle = -1;
    this.frame = undefined;
    this.sync(true);
  }

  onTab() {
    if (!this.ready) return;
    const display = this.visible && !this.runtime.gameboy;
    if (display && !this.home.isConnected) {
      this.screen.before(this.home);
      el('programDisplay').append(this.screen);
    } else if (!display && this.home.isConnected) this.home.replaceWith(this.screen);
    this.lcd.hidden = !this.runtime.gameboy;
    if (this.visible) {
      this.listing.refresh();
      this.app.apple2.refreshScreen();
    }
    this.sync(true);
  }

  private toggle(line: number) {
    if (!this.map?.lines.has(line)) return;
    if (!this.stops.delete(line)) this.stops.add(line);
    this.breakpointsChanged();
  }

  private breakpointsChanged(rebuild = false) {
    this.addresses = this.map?.addresses(this.stops) ?? [];
    if (this.hit && !this.addresses.includes(this.hit.address)) this.hit = undefined;
    button('programClear').disabled = !this.stops.size;
    button('programClear').textContent = this.stops.size ? 'Clear stops (' + this.stops.size + ')' : 'Clear stops';
    if (rebuild) this.listing.show(this.lines, this.target?.architecture ?? '', this.stops, this.map);
    else this.listing.updateStops(this.stops);
    this.sync();
  }

  private edit() {
    if (!this.target) return;
    if (this.mapped && this.state.running) button('pauseBtn').click();
    const lines = this.source.value.split('\n');
    this.stops = moveBreakpoints(this.lines, lines, this.stops);
    this.lines = lines;
    this.hit = this.stepped = undefined;
    if (this.installed?.image.source === this.source.value) {
      this.map = this.installed;
      this.renderBuild();
    } else {
      this.map = undefined;
      this.renderBuild('Edited · build to refresh the source map');
    }
  }

  private build() {
    if (!this.target || this.loading) return;
    this.map = undefined;
    try {
      this.map = this.installed?.image.source === this.source.value
        ? this.installed : new ProgramMap(assemble(this.target.id, this.source.value));
      for (const line of this.stops) if (!this.map.lines.has(line)) this.stops.delete(line);
      this.renderBuild();
    } catch (error) {
      this.renderBuild(error instanceof AssemblyError ? 'Line ' + error.line + ' · ' + error.message : String(error), true);
      if (error instanceof AssemblyError) this.listing.revealLine(error.line);
    }
  }

  private renderBuild(message?: string, failed = false) {
    const image = this.map?.image;
    this.status.textContent = message ?? (this.mapped ? 'Loaded' : 'Build ready');
    this.status.classList.toggle('error', failed);
    this.load.disabled = !image || this.loading;
    button('programBin').disabled = button('programDownloadMap').disabled = !image;
    el('programSize').textContent = image ? image.bytes.length + ' B' : '';
    button('programAddress').disabled = !this.mapped;
    button('programAddress').textContent = image ? (this.mapped ? 'Memory' : 'Load') + ' · 0x' +
      displayAddress(image, image.address) : '';
    this.lastCycle = -1;
    this.breakpointsChanged(true);
  }

  private async nextInstruction() {
    if (this.stepping || this.loading || this.state.running || !this.sourceMap || this.machine?.finished) return;
    const token = this.sequence;
    this.stepping = this.next.disabled = true;
    this.stepped = undefined;
    const before = this.state.cycle;
    try {
      await this.app.sim.step('instruction');
    } finally {
      if (token === this.sequence) {
        this.stepping = false;
        this.sync();
        if (!this.stepped && this.mapped && this.state.cycle - before >= instructionClockLimit) {
          this.status.textContent = 'Paused · No mapped instruction in ' + instructionClockLimit.toLocaleString('en-US') + ' clocks';
        }
      }
    }
  }

  private async install() {
    const map = this.map, machine = this.machine;
    if (!map || this.loading || !machine || machine !== this.runtime.sim) return;
    const token = ++this.sequence;
    if (this.state.running) button('pauseBtn').click();
    this.loading = this.source.readOnly = this.load.disabled = true;
    const controls = ['runBtn', 'stepBtn', 'resetBtn', 'programBuild', 'programSample'].map(button).filter(b => !b.disabled);
    controls.forEach(b => { b.disabled = true; });
    const { id } = map.image.target;
    const { address, entry, bytes } = map.image;
    const trace = machine.trace_enabled();
    const program = { id, address, entry, bytes };
    this.status.textContent = 'Loading…';
    try {
      const board = this.runtime.gameboy;
      if (board) {
        board.stopClock();
        if (!await board.insertProgram(program)) return;
      } else await machine.loadProgram(program);
      if (this.runtime.sim !== machine || this.sequence !== token) return;
      this.installed = map;
      this.hit = undefined;
      this.state.apple2.keyQueue = [];
      this.state.apple2.sourceMap = null;
      this.state.apple2.lastSpeakerToggles = 0;
      this.store.setCycleState(0);
      this.store.setUiCyclesPendingState(0);
      if (map.image.target.architecture === 'mos6502') this.store.setApple2DisplayHiresState(false);
      this.app.sim.resetThroughputSampling();
      this.runtime.overview?.programLoaded();
      this.app.sim.initializeTrace({ enabled: trace });
      this.app.watch.refreshTable();
      this.app.apple2.updateSpeakerAudio(0, 0);
      this.app.apple2.updateIoToggleUi();
      this.app.apple2.refreshScreen();
      this.app.apple2.refreshDebug();
      this.app.apple2.refreshMemoryView();
      this.renderBuild();
      this.reset();
      this.app.sim.refreshStatus();
    } catch (error) {
      if (this.sequence !== token || this.runtime.sim !== machine) return;
      this.status.textContent = error instanceof Error ? error.message : String(error);
      this.status.classList.add('error');
    } finally {
      if (this.sequence === token) {
        this.loading = this.source.readOnly = false;
        this.load.disabled = !this.map;
        controls.forEach(b => { b.disabled = false; });
      }
    }
  }

  private get positions() {
    const pcs = [...this.pcs];
    const core = (this.hit ?? this.stepped)?.core;
    if (core) pcs.unshift(...pcs.splice(core, 1));
    return pcs;
  }

  private reveal() {
    if (this.mapped) this.listing.position(this.positions, true, true);
  }

  sync(force = false) {
    if (!this.ready) return;
    if (this.installed && !this.pcs.length) {
      this.installed = undefined;
      this.stepped = this.hit = undefined;
      this.renderBuild('Machine image changed · load to reconnect source');
      return;
    }
    const stopped = !!this.hit && !this.state.running && this.mapped;
    setDomProperty(this.root.dataset, 'loaded', String(this.mapped));
    setDomProperty(this.root.dataset, 'stopped', String(stopped));
    setDomProperty(this.notice, 'hidden', !stopped || this.visible);
    if (stopped) {
      const note = this.describeStop();
      setReadoutText(this.notice, '● Line ' + this.listingLine());
      this.notice.title = note + ' · Show source';
    }
    if (!this.visible) return;
    const image = this.map?.image;
    const loaded = this.mapped;
    setReadoutText(this.load.querySelector('span'), loaded ? 'Reload into memory' : 'Load into memory');
    setReadoutText(el('programBytesTitle'), loaded ? 'Program memory' : 'Build output');
    setReadoutText(el('programBuildState'), loaded ? 'Loaded' : image ? 'Built' : 'Pending build');
    setDomProperty(this.pcButton, 'hidden', !loaded);
    setDomProperty(this.next, 'hidden', !loaded);
    setDomProperty(this.next, 'disabled', this.loading || this.stepping || this.state.running || !!this.machine?.finished);
    if (loaded && image) {
      const pcs = this.positions;
      this.listing.position(pcs, this.follow.checked);
      const label = pcs.length > 1 ? this.pcs.map((p, core) => 'C' + core + ' ' + displayAddress(image, p)).join('  ·  ')
        : image.target.architecture === 'x86' && pcs[0] >>> 16 === 2
          ? 'CS:IP 2000:' + displayAddress(image, pcs[0]).slice(-4)
          : 'PC 0x' + displayAddress(image, pcs[0]);
      setReadoutText(this.pcButton, label);
      if (!this.loading && !this.status.classList.contains('error')) {
        const line = this.listingLine();
        const core = (this.hit ?? this.stepped)?.core;
        const suffix = pcs.length > 1 && core != null ? ' · Core ' + core : '';
        const prefix = this.state.running ? 'Running' : (stopped ? 'Breakpoint' : 'Paused') + suffix;
        setReadoutText(this.status, prefix + (line ? ' · Line ' + line : ' · Outside source'));
      }
      if (force && this.follow.checked) this.reveal();
      this.readMemory();
    }
    if (this.runtime.gameboy) this.paintLcd(force);
  }

  private listingLine() {
    if (!this.installed || this.pc == null) return;
    return this.installed.image.rows[this.installed.index(this.pc)]?.line;
  }

  private readMemory() {
    const map = this.installed, machine = this.machine;
    const now = performance.now();
    if (!machine || !map || this.reading || this.lastCycle === this.state.cycle ||
        this.state.running && now - this.lastRead < 120) return;
    this.lastCycle = this.state.cycle;
    this.lastRead = now;
    this.reading = map;
    const epoch = this.sequence;
    const { address, bytes } = map.image;
    void Promise.resolve(machine.memory_read(address, bytes.length, { mapped: true })).then(data => {
      if (this.sequence === epoch && this.mapped && this.installed === map) this.listing.memory(data);
    }).catch(() => {
      if (this.runtime.sim === machine) setReadoutText(el('programBytesTitle'), 'Build output');
    }).finally(() => {
      this.reading = undefined;
      if (this.visible && this.mapped && !this.state.running && this.lastCycle !== this.state.cycle) this.readMemory();
    });
  }

  private paintLcd(force: boolean) {
    const sim = this.runtime.gameboy!.sim;
    const frame = sim.runner_frame_count();
    if (!force && this.frame === frame) return;
    this.frame = frame;
    const ctx = this.lcd.getContext('2d')!;
    this.pixels = readGameBoyFrame(sim, this.pixels);
    const image = ctx.createImageData(160, 144);
    paintGameBoyLcd(this.pixels, image.data);
    ctx.putImageData(image, 0, 0);
  }
}
