import { COMPACT_WORKSPACE } from '../shell/config/constants';
import { ViewControls } from './ui/view_controls';
import { renderPipeline } from '../rv32_pipeline/display';
import { firstDigit, isProcessor, variantIndex } from '../processors/experiments';
import { ProcessorDisplay } from '../processors/display';
import { renderSparcDisplay } from '../sparc64/display';
import { decodeSparcScreen } from '../sparc64/screen';
import { guest } from '../sparc64/model';
import { html, render } from 'lit';
import { setReadoutText } from '../../core/lib/dom_updates';
import type { AppState } from '../../types/state';
import type { RuntimeContext } from '../../types/runtime';
import type { ControllerRegistry } from '../../types/services';
import { bootFiles, reachedPrompt } from '../ao486/boot_progress';
import { isAo486Runner } from '../ao486/preset';
import { boardStatus, renderBoardStatus } from '../ao486/board_status';
import type { RhdlHierarchy } from '../explorer/ui/outline_panel';
import { HierarchyActivity } from '../explorer/lib/hierarchy_activity';
import type { ExplorerStateLike } from '../explorer/lib/types';
import { focusSchematic } from '../explorer/lib/schematic_focus';
import { focusSystemComponent, resolveSystemFocus, systemDestination } from '../explorer/lib/system_focus';
import { getRunSpeed, isRunSpeed, setRunSpeed, type RunSpeed } from '../sim/services/speed';
import { ActivitySampler, type ActivityBatch, type ActivitySnapshot } from './lib/activity';
import { blocksFor, boards, demos, isSerial, knownRunner, linkedDemo, mapTarget, viewLink, views, type Block, type Demo, type MapTarget, type Runner } from './lib/catalog';
import { ActivityTime, BoardHistory, History, MemoryActivity, hex } from './lib/history';
import { activityPanel, gallery, systemMap, type GalleryGroup } from './ui/templates';
import { GliderDetail } from './ui/glider';

type Pins = ConstructorParameters<typeof ActivitySampler>[1];
const byId = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

export function measuredSpeed(hz: number) {
  if (!Number.isFinite(hz) || hz <= 0) return '0 Hz';
  if (hz >= 1e6) return `${(hz / 1e6).toFixed(2)} MHz`;
  if (hz >= 1e3) return `${(hz / 1e3).toFixed(1)} kHz`;
  return `${hz.toFixed(hz < 10 ? 1 : 0)} Hz`;
}

export class SystemOverview {
  archiveSample?: () => void;
  private readonly events = new AbortController();
  private readonly root = byId('ioTab');
  private readonly rate = byId('achievedSpeed');
  private readonly shell = byId('appShell');
  private readonly gliderZoom = byId<HTMLButtonElement>('gliderZoom');
  private readonly gliderView = byId('gliderDetail');
  private glider?: GliderDetail;
  private readonly pipeline = byId('pipelineDisplay');
  private readonly processor = new ProcessorDisplay(byId('processorDisplay'),
    byId<HTMLAnchorElement>('processorSource'), byId<HTMLAnchorElement>('processorAssembly'));
  private readonly sparc = byId('sparcDisplay');
  private readonly boot = byId('dosBoot');
  private readonly hardware = byId('dosHardware');
  private readonly startup = byId('dosStartup');
  private bootFile = -1;
  private promptReached = false;
  private readonly map = byId('systemMap');
  private readonly hierarchy = byId<RhdlHierarchy>('componentTree');
  private readonly diagram = byId<RhdlHierarchy>('systemDiagram');
  private readonly metrics = byId('systemActivity');
  private readonly ports = byId('portDisplay');
  private readonly details = this.root.querySelector('details')!;
  private readonly speed = byId<HTMLSelectElement>('runSpeed');
  private readonly dialog = byId<HTMLDialogElement>('demoGallery');
  private readonly params = new URLSearchParams(location.search);
  private sampler?: ActivitySampler;
  private snapshot?: ActivitySnapshot;
  private board?: BoardHistory;
  private activity?: HierarchyActivity;
  private histories: History[] = [];
  private readonly blocks = new Map<Block, History>();
  private memory = new MemoryActivity('generic');
  private pins?: Pins;
  private portNames: Array<{ name: string; direction: string; bits: number }> = [];
  private runner: Runner = 'generic';
  private demo?: Demo;
  private focus?: MapTarget;
  private enabled = true;
  private ready = false;
  private lastCycle = -1;
  private lastPicture = -1;
  private lastPaint = -Infinity;
  private paintTimer = 0;
  private toastTimer = 0;
  private activityTime = new ActivityTime();
  inset = false;

  readonly views: ViewControls;

  constructor(private runtime: RuntimeContext, private state: AppState, private app: ControllerRegistry) {
    this.views = new ViewControls(runtime, state, app);
  }

  initialize() {
    const { signal } = this.events;
    const button = (id: string, action: () => void) => {
      const el = byId<HTMLButtonElement>(id);
      el.disabled = false;
      el.addEventListener('click', action, { signal });
    };
    for (const name of ['hierarchy-schematic', 'hierarchy-source', 'hierarchy-open']) {
      document.addEventListener(name, e => {
        const { nodeId, signalName, liveName, pins } = (e as CustomEvent).detail;
        if (this.state.activeTab === 'ioTab') this.setInset(this.views.displayEnabled);
        if (name === 'hierarchy-schematic') {
          focusSchematic(this.state as unknown as ExplorerStateLike, nodeId, signalName, liveName);
          this.app.shell.setActiveTab('componentGraphTab');
        } else {
          this.app.shell.setActiveTab('componentTab');
          if (name === 'hierarchy-source') this.hierarchy.showSource(nodeId, signalName);
          else this.hierarchy.showNode(nodeId, signalName, pins);
        }
      }, { signal });
    }
    this.diagram.addEventListener('hierarchy-root', () => this.showBoard(), { signal });
    const speed = this.params.get('speed');
    if (isRunSpeed(speed)) setRunSpeed(this.runtime, speed);
    this.speed.disabled = false;
    this.speed.value = getRunSpeed(this.runtime);
    this.speed.addEventListener('change', () => {
      setRunSpeed(this.runtime, this.speed.value as RunSpeed);
      // Refresh workload links even when the experiment is paused or complete.
      if (isProcessor(this.runner)) this.paint();
    }, { signal });
    button('showDemos', () => {
      const select = (filter: GalleryGroup) => {
        render(gallery(this.runner, this.demo, filter, select), this.dialog);
        this.dialog.scrollTop = 0;
      };
      select('all');
      this.dialog.showModal();
    });
    button('shareView', () => this.share());
    button('gliderZoom', () => this.showGliderDetail(this.gliderView.hidden));
    button('presentView', () => this.presentation(!this.shell.classList.contains('presenting')));
    button('returnToSystem', () => {
      this.showBoard();
      this.app.shell.setActiveTab('ioTab');
      byId('exploreBlock')?.focus();
    });
    button('hideInset', () => {
      this.setInset(false);
      this.memory.forgetScreen();
      this.app.sim.refreshStatus();
      byId(`tab-${this.state.activeTab}`)?.focus();
    });
    this.details.addEventListener('toggle', () => {
      if (this.details.open) this.app.apple2.refreshDebug();
      this.app.shell.dashboard.refreshRowSizing('ioTab');
    }, { signal });
    document.addEventListener('fullscreenchange', () => {
      if (!document.fullscreenElement) this.presentation(false);
    }, { signal });
    document.addEventListener('keydown', event => {
      if (event.key === 'Escape' && !this.dialog.open && this.shell.classList.contains('presenting')) {
        this.presentation(false);
      }
    }, { signal });
    document.addEventListener('visibilitychange', () => this.onVisibilityChange(document.hidden), { signal });

    // Reflow the UART even when the board is paused or entering the inset.
    const resize = new ResizeObserver(() => {
      if (isSerial(this.runner) && (this.visible || this.inset)) this.app.apple2.refreshScreen();
    });
    resize.observe(byId('apple2TextScreen'));
    signal.addEventListener('abort', () => resize.disconnect(), { once: true });

    const inset = new ResizeObserver(() => {
      if (this.inset) this.hierarchy.style.setProperty('--inset-height', this.root.offsetHeight + 'px');
    });
    inset.observe(this.root);
    signal.addEventListener('abort', () => inset.disconnect(), { once: true });

    this.ready = true;
    this.views.initialize(this.params, signal, tab => {
      if (tab === 'componentTab') {
        if (this.diagram.hidden) this.openExplorer(tab, this.views.displayEnabled);
        else this.diagram.openHierarchy();
      } else {
        if (tab === 'componentGraphTab') this.setInset(this.views.displayEnabled);
        this.app.shell.setActiveTab(tab);
      }
    });
    if (!this.runtime.sim) {
      this.unavailable();
      return;
    }
    const focus = this.params.get('focus');
    if (focus === 'none') this.focus = undefined;
    else if (focus) this.focus = mapTarget(this.runner, focus) ?? this.focus;
    const requested = this.params.get('view');
    const view = requested === 'components' ? 'hierarchy' : requested;
    if (view && Object.hasOwn(views, view)) {
      if (view === 'schematic' || view === 'hierarchy') {
        if (!focus) this.focus = undefined;
        const inset = this.params.get('inset');
        this.openExplorer(views[view], inset === '1' || (inset !== '0' && !!this.focus));
      } else this.app.shell.setActiveTab(views[view as keyof typeof views]);
    }
    this.sync();
    if (linkedDemo(location.search, this.runner) && !this.state.running) {
      byId('runBtn').click();
    }
  }

  dispose() {
    this.events.abort();
    this.processor.dispose();
    this.views.dispose();
    this.state.components.activity = undefined;
    clearTimeout(this.paintTimer);
    clearTimeout(this.toastTimer);
  }

  // Bind to a committed machine, never a pending selection in the runner picker.
  loaded(id: string, demo?: string) {
    this.runner = knownRunner(id);
    this.views.loaded(this.runner);
    this.showBoard();
    this.demo = demos.find(d => d.runner === this.runner && d.id === demo);
    this.focus = this.demo?.block;
    this.pins = this.runtime.sim as Pins;
    this.root.dataset.runner = this.runner;
    this.shell.dispatchEvent(new CustomEvent('project-loaded', { detail: this.runner }));
    this.gliderZoom.hidden = this.demo?.id !== 'glider';
    this.gliderView.replaceChildren();
    this.glider = this.gliderZoom.hidden ? undefined : new GliderDetail(this.gliderView);
    this.showGliderDetail(!!this.glider);
    if (this.runner === 'nvdla' && variantIndex('nvdla', new URLSearchParams(location.search)) < firstDigit) {
      byId('screenName').textContent = 'INT8 convolution';
    }
    const pc = isAo486Runner(this.runner);
    byId('apple2HiresCanvas').setAttribute('aria-label', pc ? 'VGA text display' : 'Graphics display');
    this.pipeline.hidden = this.runner !== 'riscv_pipeline';
    this.processor.load(this.runner);
    this.sparc.hidden = this.runner !== 'sparc64';
    byId('sparcSource').hidden = this.sparc.hidden;
    this.boot.hidden = !pc;
    this.hardware.hidden = this.runner !== 'ao486';
    this.startup.hidden = true;
    this.bootFile = -1;
    this.promptReached = false;
    const serial = isSerial(this.runner);
    const lineInput = serial || pc;
    const input = byId<HTMLInputElement>('apple2KeyInput');
    input.value = '';
    input.setCustomValidity('');
    if (pc) input.removeAttribute('maxlength');
    else input.maxLength = serial ? 128 : 1;
    input.placeholder = serial ? 'Serial input' : lineInput ? 'DOS command' : 'Key';
    input.setAttribute('aria-label', serial ? 'Send a line to the serial console' : lineInput ? 'DOS command' : 'Keyboard input');
    byId('apple2SendKeyBtn').textContent = lineInput ? 'Send line' : 'Send';
    this.ports.hidden = this.runner !== 'generic';
    this.portNames = [];
    if (!this.ports.hidden) {
      const add = (names: readonly string[] = [], direction: string) => {
        for (const name of names.slice(0, 32)) {
          this.portNames.push({ name, direction, bits: this.runtime.irMeta?.widths.get(name) ?? 0 });
        }
      };
      add(this.pins.input_names?.(), 'In');
      add(this.pins.output_names?.(), 'Out');
    }
    this.resetActivity();
  }

  programLoaded() {
    this.focus = undefined;
    this.demo = undefined;
    this.glider = undefined;
    this.gliderView.hidden = this.gliderZoom.hidden = this.boot.hidden = this.startup.hidden = true;
    byId('screenName').textContent = isAo486Runner(this.runner) ? 'VGA text'
      : isSerial(this.runner) ? 'Serial console' : this.runner === 'sparc64' ? 'Framebuffer' : boards[this.runner].screen;
    if (isAo486Runner(this.runner)) byId<HTMLInputElement>('apple2KeyInput').placeholder = 'Keyboard input';
    this.resetActivity();
  }

  resetActivity(replay = false) {
    if (isAo486Runner(this.runner) && !this.state.cycle) this.updateBoot(true);
    if (!this.sparc.hidden && !this.state.cycle) renderSparcDisplay(this.sparc, null, !!this.runtime.program?.image);
    this.activityTime = new ActivityTime();
    this.snapshot = undefined;
    this.sampler = this.pins && this.enabled ? new ActivitySampler(this.runner, this.pins, this.runtime.irMeta) : undefined;
    this.board = this.pins && this.enabled && this.runner === 'ao486' ? new BoardHistory(this.pins) : undefined;
    this.activity = this.pins && this.enabled ? new HierarchyActivity(this.runner, this.pins) : undefined;
    this.state.components.activity = this.activity;
    const shared = { board: this.board, activity: this.activity, toggle: this.toggle };
    this.diagram.setActivity(shared);
    this.hierarchy.setActivity(shared);
    const sources: Block[] = this.runner === 'generic' ? ['input', 'cpu', 'display']
      : this.runner === 'sparc64' ? ['cpu', 'cpu1', 'bus']
      : isAo486Runner(this.runner) ? ['cpu', 'memory', 'floppy']
      : this.runner === 'gameboy' ? ['cpu', 'memory', 'display'] : ['cpu', 'memory', 'bus'];
    // Share the same samples between the three charts and the hardware blocks.
    this.blocks.clear();
    const displayed = this.runner === 'ao486' ? sources : Object.keys(blocksFor(this.runner)) as Block[];
    for (const id of new Set([...sources, ...displayed])) this.blocks.set(id, new History(id));
    this.histories = sources.map(id => this.blocks.get(id)!);
    this.memory = new MemoryActivity(this.runner);
    // Let the next live sample or completion paint a timed replay. Keep
    // a manual reset synchronous, even if the previous run just finished.
    this.lastPaint = replay ? performance.now() : -Infinity;
    this.lastCycle = this.lastPicture = -1;
    this.sample(this.state.cycle);
  }

  get detailsOpen() { return this.details.open; }
  releaseInputs() { this.processor.release(); }

  private get visible() {
    return this.state.activeTab === 'ioTab' && !document.hidden;
  }

  sample(cycle: number, batch?: ActivityBatch) {
    if (this.archiveSample) return this.archiveSample();
    if (!this.pins || this.pins !== this.runtime.sim) return;
    // The activity graph is intentionally limited to 10 Hz. Deliver every
    // Atari VSYNC from the worker to the visible canvas before another
    // request can overwrite that hardware snapshot.
    if (this.runner === 'atari2600' && this.ready && this.state.running && this.views.displayEnabled &&
        (this.visible || (this.inset && !document.hidden))) {
      const picture = this.pins.peek('frames');
      if (picture !== this.lastPicture) {
        this.lastPicture = picture;
        this.processor.paint(this.pins, true, getRunSpeed(this.runtime));
      }
    }
    if (!this.sampler) return;
    // The same machine also runs while the user explores the hierarchy or
    // schematic. Retain short jobs that finish before the next status paint.
    if (document.hidden) return;
    if (cycle < this.lastCycle) {
      this.resetActivity();
      return;
    }
    const now = performance.now();
    this.lastCycle = cycle;
    const elapsed = this.activityTime.at(now, this.state.running);
    const snapshot = this.snapshot = this.sampler.sample(cycle, batch, elapsed);
    this.board?.sample(cycle, elapsed);
    this.activity?.sample((this.state as unknown as ExplorerStateLike).components.model, elapsed);
    this.memory.observe(snapshot, elapsed);
    for (const [id, history] of this.blocks) history.observe(snapshot[id], elapsed);
    if (this.visible) this.schedulePaint(now);
  }

  sentInput() { this.sample(this.state.cycle, { inputSent: true }); }

  private updateBoot(reset: boolean) {
    if (this.runtime.program?.image) return;
    const file = reset ? 0 : this.pins?.peek('floppy_boot_file') ?? 0;
    const prompt = !reset && (this.promptReached || reachedPrompt(byId('apple2TextScreen').textContent || ''));
    if (this.bootFile === file && this.promptReached === prompt) return;
    this.bootFile = file;
    this.promptReached = prompt;
    const stage = prompt ? 3 : file >= 4 ? 2 : file > 0 ? 1 : 0;
    const steps = ['BIOS', 'DOS', 'Shell', 'Prompt'];
    render(html`${steps.map((label, i) => html`
      <span class=${i < stage || prompt ? 'done' : i === stage ? 'current' : ''}
            aria-current=${i === stage ? 'step' : 'false'}>${label}</span>`)}`, this.boot);
    this.schedulePaint(performance.now());
  }

  sparcScreen(packet: Uint8Array) {
    if (this.runner !== 'sparc64' || this.pins !== this.runtime.sim) return;
    const screen = decodeSparcScreen(packet);
    if (!screen) return;
    renderSparcDisplay(this.sparc, screen, !!this.runtime.program?.image);
    this.screenBytes(guest.frameBase, screen.frame);
  }

  private showGliderDetail(show: boolean) {
    this.gliderView.hidden = !show;
    this.gliderZoom.textContent = show ? 'Full 80 × 24' : 'Zoom corners';
    byId('screenName').textContent = show ? 'Glider · 20 × 14' : boards[this.runner].screen;
  }

  screenBytes(start: number, bytes: Uint8Array) {
    if (this.glider && start === 0x0800 && this.pins === this.runtime.sim) this.glider.update(bytes);
    if (isAo486Runner(this.runner) && this.pins === this.runtime.sim) {
      this.updateBoot(!this.state.cycle);
      if (this.inset && !this.hardware.hidden) this.schedulePaint(performance.now());
    }
    const samplingInset = this.inset && !document.hidden;
    if (!this.enabled || !(this.visible || samplingInset) || !this.pins || this.pins !== this.runtime.sim) return;
    const changed = this.memory.screenBytes(start, bytes);
    if (changed && this.snapshot) {
      this.snapshot.display.level = 1;
      // Some framebuffers (notably the CPU-only VGA host) have no write counter.
      if (!this.snapshot.display.bits && !this.snapshot.display.event) {
        this.blocks.get('display')?.add(1, this.activityTime.at(performance.now(), this.state.running));
      }
    }
    if (this.visible) this.schedulePaint(performance.now());
  }

  onVisibilityChange(hidden: boolean) {
    this.activityTime.pause();
    if (hidden) {
      this.memory.forgetScreen();
      return;
    }
    // A throttled timer may never have observed the hidden tab. Start
    // the board's pacing deadline at resume, without charging hidden time.
    const sim = this.runtime.sim as { boardHz?: number } | null;
    if (this.state.running && sim?.boardHz) this.app.sim.resetThroughputSampling();
    this.sync();
  }

  onTab(tab: string) {
    this.views.onTab(tab);
    if (tab !== 'componentGraphTab' && tab !== 'componentTab') this.setInset(false);
    if (tab !== 'ioTab' && !this.inset) this.memory.forgetScreen();
    if (tab === 'ioTab') this.lastPaint = -Infinity;
    if (tab === 'ioTab' && this.ready) queueMicrotask(() => this.sync());
  }

  sync() {
    if (!this.ready) return;
    if (this.archiveSample) return this.archiveSample();
    if (!this.state.running) this.activityTime.pause();
    const rate = measuredSpeed(this.state.running ? this.runtime.throughput.cyclesPerSecond : 0);
    setReadoutText(this.rate, rate);
    if (!this.runtime.sim) {
      this.unavailable();
      return;
    }
    if (this.runner === 'generic' && (this.visible || this.inset)) {
      if (this.state.running) this.schedulePaint(performance.now());
      else this.renderPorts();
    }
    this.views.sync();
    if (!this.visible) {
      if (this.inset && !document.hidden && isProcessor(this.runner)) {
        if (this.state.running) this.schedulePaint(performance.now());
        else this.paint();
      }
      return;
    }
    // Paint the stage strip and fetch PC from the same worker snapshot.
    // Stages remain visible when history sampling is turned off.
    if ((!this.pipeline.hidden || !this.hardware.hidden || isProcessor(this.runner)) && !this.enabled) {
      if (this.state.running) this.schedulePaint(performance.now());
      else this.paint();
    }
    if (this.state.cycle !== this.lastCycle || !this.state.running) this.sample(this.state.cycle);
    if (this.lastPaint === -Infinity || (!this.state.running && this.enabled)) this.paint();
  }

  private unavailable() {
    this.pins = undefined;
    this.processor.load('generic');
    this.hardware.hidden = this.startup.hidden = this.boot.hidden = true;
    this.gliderZoom.hidden = this.gliderView.hidden = true;
    this.snapshot = undefined;
    this.board = undefined;
    this.state.components.activity = this.activity = undefined;
    this.diagram.setActivity({});
    this.hierarchy.setActivity({});
    this.metrics.hidden = true;
    const error = this.runtime.workerError;
    render(html`<p class="map-notice">${error ? error + ' Choose Load to retry.' :
      'Select a runner and choose Load. See the event log for details.'}</p>`, this.map);
    this.details.open = true;
  }

  private renderPorts() {
    if (!this.pins || this.pins !== this.runtime.sim) return;
    const pins = this.pins;
    render(html`<div class="port-list">
      ${this.portNames.map(({ direction, name, bits }) => html`<div>
        <small>${direction}</small><span>${name}</span>
        <b>${!pins.has_signal(name) || bits > 32 ? '—' : bits === 1 ? pins.peek(name) : hex(pins.peek(name) >>> 0, Math.ceil(bits / 4))}</b>
      </div>`)}
      ${!this.portNames.length ? 'No input or output ports in this model.' : ''}
    </div>`, this.ports);
  }

  private schedulePaint(now: number) {
    if (this.paintTimer || !this.ready) return;
    const delay = Math.max(0, this.lastPaint + 100 - now);
    this.paintTimer = window.setTimeout(() => this.paint(), delay);
  }

  private paint() {
    clearTimeout(this.paintTimer);
    this.paintTimer = 0;
    if ((!this.visible && !this.inset) || document.hidden || !this.pins || this.pins !== this.runtime.sim || !this.ready) return;
    this.lastPaint = performance.now();
    if (this.runner === 'generic' && this.state.running) this.renderPorts();
    if (isProcessor(this.runner)) this.processor.paint(this.pins, this.state.running, getRunSpeed(this.runtime));
    if (!this.hardware.hidden) {
      renderBoardStatus(this.hardware, this.startup,
        boardStatus(this.pins, this.state.cycle, byId('apple2TextScreen').textContent || ''));
      if (this.runtime.program?.image) this.startup.hidden = true;
    }
    if (this.inset) return;
    if (!this.pipeline.hidden) renderPipeline(this.pipeline, this.pins);
    if (this.views.diagramEnabled && !this.map.hidden) render(systemMap({
      runner: this.runner, snapshot: this.snapshot, focus: this.focus, program: this.runtime.program?.image?.target.fileName,
      demo: this.runtime.gameboy?.isDefault === false ? undefined : this.demo, sampling: this.enabled,
      complete: (this.runner === 'sparc64' || isProcessor(this.runner)) && !!(this.runtime.sim as { finished?: string }).finished,
      bootFile: bootFiles[this.bootFile], promptReached: this.promptReached,
      board: this.board, histories: this.blocks,
      startupKey: isAo486Runner(this.runner) && this.pins.has_signal('startup_key_sent') && !!this.pins.peek('startup_key_sent'),
      select: this.select, clear: this.clearFocus, toggle: this.toggle, explore: this.explore
    }), this.map);
    this.metrics.hidden = !this.views.diagramEnabled || !this.enabled || !this.snapshot;
    if (!this.metrics.hidden && this.snapshot) render(activityPanel(this.snapshot, this.histories, this.memory), this.metrics);
  }

  private showBoard() {
    byId('diagramHeading').hidden = this.diagram.hidden = true;
    this.map.hidden = false;
    this.lastPaint = -Infinity;
    if (this.ready) this.paint();
  }

  private clearFocus = () => {
    this.focus = undefined;
    this.paint();
    byId('exploreBlock')?.focus();
  };

  private select = (block: MapTarget) => {
    this.focus = block;
    this.paint();
    this.app.components.refreshExplorer();
    const result = systemDestination(this.state.components.model, this.runner, block, this.focusSample);
    if (!result) return;
    byId('diagramHeading').hidden = this.diagram.hidden = false;
    this.map.hidden = true;
    this.app.components.refreshExplorer();
    const { node, signal } = result;
    this.diagram.showDevice(node.id, signal ? signal.name : undefined, block === 'cpu');
  };

  private toggle = () => {
    this.enabled = !this.enabled;
    this.resetActivity();
    if (this.enabled) this.app.apple2.refreshScreen();
    this.paint();
  };

  private get focusSample() {
    if (!this.snapshot || !this.focus || this.runner === 'ao486') return;
    return { label: this.snapshot[this.focus as Block].label, operation: this.snapshot.operation };
  }

  private explore = () => this.openExplorer('componentGraphTab', this.views.displayEnabled);

  private openExplorer(tab: 'componentGraphTab' | 'componentTab', inset: boolean) {
    this.app.components.refreshExplorer();
    if (this.focus) {
      focusSystemComponent(this.state.components, this.runner, this.focus, this.app.components.setGraphFocus, this.focusSample);
    } else {
      this.app.components.setGraphFocus(null);
    }
    this.setInset(inset);
    this.app.shell.setActiveTab(tab);
    if (tab === 'componentTab') {
      const { selectedNodeId, graphHighlightedSignal } = (this.state as unknown as ExplorerStateLike).components;
      if (selectedNodeId) this.hierarchy.showDevice(selectedNodeId, graphHighlightedSignal?.signalName || undefined, this.focus === 'cpu');
    }
    byId(`tab-${tab}`).focus();
  }

  private setInset(active: boolean) {
    this.inset = active;
    this.root.classList.toggle('is-inset', active);
    this.hierarchy.toggleAttribute('inset', active);
    byId('gameboyPanel').toggleAttribute('inset', active);
  }

  private async presentation(active: boolean) {
    if (active && !this.state.sidebarCollapsed && matchMedia(COMPACT_WORKSPACE).matches) this.app.shell.setSidebarCollapsed(true);
    this.shell.classList.toggle('presenting', active);
    const button = byId('presentView');
    button.setAttribute('aria-pressed', String(active));
    button.title = active ? 'Exit presentation mode (Esc)' : 'Presentation mode';
    // Embedded viewers may block native fullscreen. The in-page layout and
    // Escape shortcut remain available in that case.
    if (active) await this.shell.requestFullscreen?.().catch(() => {});
    // Escape or a second click can arrive while fullscreen is still opening.
    if (!this.shell.classList.contains('presenting') && document.fullscreenElement === this.shell) {
      await document.exitFullscreen().catch(() => {});
    }
    window.dispatchEvent(new Event('resize'));
  }

  private async share() {
    const { activeTab, components } = this.state;
    const explorer = activeTab === 'componentGraphTab' || activeTab === 'componentTab';
    const target = activeTab === 'componentTab' ? components.selectedNodeId : components.graphFocusId;
    // Only a known block may be shared. Do not leak a local module path or
    // silently reopen a stale block after navigating away in the explorer.
    let focus: MapTarget | null | undefined = activeTab === 'ioTab' || explorer ? this.focus ?? null : undefined;
    if (explorer && focus && resolveSystemFocus(components.model, this.runner, focus, this.focusSample) !== target) {
      focus = null;
    }
    const view = viewLink(location.href, this.runner, activeTab, getRunSpeed(this.runtime),
      { focus, demo: this.demo?.id, inset: this.inset });
    const url = activeTab === 'ioTab' ? this.views.share(view) : view;
    try {
      await navigator.clipboard.writeText(url);
      const status = byId('shareStatus');
      status.hidden = false;
      status.textContent = 'View link copied · opens a fresh simulation';
      clearTimeout(this.toastTimer);
      this.toastTimer = window.setTimeout(() => { status.hidden = true; }, 3200);
    } catch {
      render(html`<form method="dialog"><h2>Copy view link</h2>
        <p>This link starts a fresh simulation. Files, memory and inputs are private.</p>
        <input aria-label="View link" readonly .value=${url}><button>Done</button>
      </form>`, this.dialog);
      this.dialog.showModal();
      this.dialog.querySelector('input')?.select();
    }
  }
}
