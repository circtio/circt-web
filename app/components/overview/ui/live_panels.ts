import { html, nothing, render, type TemplateResult } from 'lit';
import { observeRenderVisibility } from '../../../core/lib/render_visibility';
import type { RuntimeContext } from '../../../types/runtime';
import type { ControllerRegistry } from '../../../types/services';
import type { AppState } from '../../../types/state';
import type { ProgramImage } from '../../editor/assembler';
import { isSerial, knownRunner, type Runner } from '../lib/catalog';
import {
  addressWindow, memoryRegion, programCounters, SampleHistory, signalPath, type PreviewPins
} from '../lib/live_panels';
import { livePanelStyle } from './live_panel_style';

interface PreviewMachine extends PreviewPins {
  processorVariant?: number;
  generation?: number;
  closed?: boolean;
  pendingAdvance?: Promise<unknown>;
  memory_read?(address: number, length: number, options: { mapped: boolean }): Uint8Array | Promise<Uint8Array>;
}

type Panel = 'memory' | 'waveforms';
type Region = NonNullable<ReturnType<typeof memoryRegion>>;
type Page = ReturnType<typeof addressWindow>;

const paths = {
  memory: 'M5 5h14v14H5z M9 9h6v6H9z M9 2v3m6-3v3M9 19v3m6-3v3M2 9h3m-3 6h3m14-6h3m-3 6h3',
  waveforms: 'M2 17h5V7h5v10h5V7h5',
  expand: 'M14 4h6v6 M20 4l-7 7 M4 14v6h6 M4 20l7-7',
  hide: 'M6 6l12 12M18 6 6 18',
  previous: 'M15 6l-6 6 6 6', next: 'M9 6l6 6-6 6'
};

function icon(name: keyof typeof paths) {
  return html`<svg class="ui-icon" aria-hidden="true" viewBox="0 0 24 24"><path d=${paths[name]}></path></svg>`;
}

function button(name: keyof typeof paths, label: string, action: () => void, disabled = false) {
  return html`<button type="button" aria-label=${label} title=${label} ?disabled=${disabled} @click=${action}>${icon(name)}</button>`;
}

function hex(n: number, width = 2) {
  return n.toString(16).toUpperCase().padStart(width, '0');
}

function memoryTable(page: Page, columns: number, rows: number, bytes: Uint8Array, pcs: readonly number[], mask: number) {
  const digits = page.address > 0xffffff ? 8 : page.address > 0xffff ? 5 : 4;
  return html`<div class="preview-memory" style=${'--columns:' + columns}>
    <table aria-label="Memory bytes in hexadecimal">
      <thead><tr><th scope="col">Address</th>
        ${Array.from({ length: columns }, (_, i) => html`<th scope="col">${hex(i)}</th>`)}
        <th scope="col">Text</th></tr></thead>
      <tbody>${Array.from({ length: rows }, (_, row) => {
        const address = page.address + row * columns;
        const data = bytes.subarray(row * columns, (row + 1) * columns);
        let ascii = '';
        const cells = Array.from({ length: columns }, (_, i) => {
          if (i >= data.length) return html`<td></td>`;
          const byte = data[i];
          const code = byte & mask;
          const printable = code >= 32 && code < 127;
          ascii += printable ? String.fromCharCode(code) : '·';
          const active = pcs.includes(address + i);
          const label = (active ? 'Program counter · ' : '') + '0x' + hex(address + i, digits);
          return html`<td title=${label} data-address=${address + i} ?data-pc=${active}
            aria-current=${active ? 'location' : nothing} ?data-printable=${printable} ?data-dim=${code <= 32}>
            <span>${hex(byte)}</span></td>`;
        });
        return html`<tr><th scope="row">${data.length ? hex(address, digits) : ''}</th>${cells}<td>${ascii}</td></tr>`;
      })}</tbody>
    </table></div>`;
}

export class LivePanels {
  private readonly hosts = {
    memory: document.getElementById('systemMemory')!,
    waveforms: document.getElementById('systemWaveforms')!
  };
  private readonly style = document.createElement('style');
  private readonly visible = new Set<Panel>();
  private readonly teardown: Array<() => void> = [];
  private runner: Runner = 'generic';
  private machine?: PreviewMachine;
  private image?: ProgramImage;
  private generation?: number;
  private cycle = -1;
  private lastPaint = -Infinity;
  private timer = 0;
  private closed = false;
  private history = new SampleHistory();
  private laneCount = 4;
  private sampleCount = 24;
  private columns = 8;
  private rows = 4;
  private showProgram = true;
  private pinned?: number;
  private revision = 0;
  private reading?: { queued: boolean };

  constructor(
    private runtime: RuntimeContext,
    private state: AppState, private app: ControllerRegistry
  ) {
    this.style.textContent = livePanelStyle;
    document.head.append(this.style);
    const resize = new ResizeObserver(entries => {
      for (const { target, contentRect: { width, height } } of entries) {
        if (!width || !height) continue;
        if (target === this.hosts.memory) {
          this.columns = width >= 850 ? 16 : width >= 350 ? 8 : 4;
          this.rows = Math.min(14, Math.max(4, Math.floor((height - 59) / 21)));
          this.revision++;
        } else {
          this.laneCount = Math.min(10, Math.max(4, Math.floor((height - 34) / 33)));
          this.sampleCount = Math.max(8, Math.floor(width * .75 / 21));
        }
      }
      this.sync();
    });
    this.teardown.push(() => resize.disconnect());
    for (const panel of ['memory', 'waveforms'] as const) {
      const host = this.hosts[panel];
      host.setAttribute('aria-label', panel === 'memory' ? 'Memory' : 'Waveforms');
      resize.observe(host);
      this.teardown.push(observeRenderVisibility(host, visible => {
        if (visible) this.visible.add(panel);
        else this.visible.delete(panel);
        this.sync();
      }));
    }
  }

  loaded(id: string) {
    this.runner = knownRunner(id);
    this.machine = this.runtime.sim as PreviewMachine;
    this.reset();
  }

  private reset() {
    this.revision++;
    this.reading = undefined;
    this.generation = this.machine?.generation;
    this.image = this.runtime.program?.image;
    this.pinned = undefined;
    this.showProgram = true;
    this.history = new SampleHistory();
    this.lastPaint = -Infinity;
  }

  dispose() {
    this.closed = true;
    clearTimeout(this.timer);
    for (const dispose of this.teardown) dispose();
    this.style.remove();
    for (const host of Object.values(this.hosts)) render(nothing, host);
  }

  private showing(panel: Panel) {
    return !this.closed && !document.hidden && this.state.activeTab === 'ioTab' &&
      this.visible.has(panel) && !this.hosts[panel].hidden;
  }

  private get active() {
    return this.machine && this.runtime.sim === this.machine && !this.machine.closed ? this.machine : undefined;
  }

  sync() {
    const waves = this.showing('waveforms');
    if (!waves && !this.showing('memory')) return;
    const sim = this.active;
    if (this.runtime.program?.image !== this.image || this.state.cycle < this.cycle ||
        this.generation !== sim?.generation) this.reset();
    this.cycle = this.state.cycle;
    if (sim && waves) this.history.capture(sim, this.state.watches, this.cycle);
    const delay = this.lastPaint + 100 - performance.now();
    if (this.state.running && delay > 0) {
      if (!this.timer) this.timer = window.setTimeout(() => this.paint(), delay);
    } else this.paint();
  }

  private paint() {
    clearTimeout(this.timer);
    this.timer = 0;
    this.lastPaint = performance.now();
    if (this.showing('waveforms')) this.paintWaves();
    if (this.showing('memory')) void this.readMemory();
  }

  private panel(panel: Panel, tools: TemplateResult | null, content: TemplateResult | string) {
    const label = panel === 'memory' ? 'Memory' : 'Waveforms';
    const expand = () => this.app.shell.setActiveTab(panel === 'memory' ? 'memoryTab' : 'vcdTab');
    const hide = () => this.hosts[panel].dispatchEvent(new CustomEvent('hide-panel', {
      bubbles: true, composed: true, detail: panel
    }));
    render(html`<div class="live-preview">
      <header><h2>${icon(panel)}${label}</h2>${tools}
        ${button('expand', 'Expand ' + label, expand)}
        ${button('hide', 'Hide ' + label, hide)}
      </header>
      ${typeof content === 'string' ? html`<div class="preview-empty">${content}</div>` : content}
    </div>`, this.hosts[panel]);
  }

  private paintWaves() {
    const { cycles, lanes } = this.history.view(this.sampleCount);
    if (!this.active || !cycles.length) {
      this.panel('waveforms', null, this.active ? 'Add signals in Waveforms to preview their values.' : 'Load a machine to view signals.');
      return;
    }
    const first = cycles[0].toLocaleString('en-US');
    const last = cycles.at(-1)!.toLocaleString('en-US');
    const range = html`<span class="preview-caption preview-range"
      title=${cycles.length + ' snapshots, equally spaced by sample. Open Waveforms for the full trace.'}>
      Samples · <span class="preview-early">${cycles.length === 1 ? '' : first + ' – '}</span>${last}</span>`;
    this.panel('waveforms', range, html`<div class="preview-traces" style=${'--samples:' + cycles.length}
      role="list" aria-label="Sampled watch values">
      ${lanes.slice(0, this.laneCount).map(({ name, width, samples }) => {
        const value = samples.at(-1)!;
        const formatted = width === 1 ? String(value) : '0x' + hex(value, Math.ceil(width / 4));
        return html`<div class="preview-lane" role="listitem" title=${name + ' · ' + width + ' bit · ' + formatted}>
          <div class="preview-label"><span class="preview-name">${name}</span><span>${formatted}</span></div>
          <svg aria-hidden="true" preserveAspectRatio="none" viewBox=${'0 0 ' + samples.length * 10 + ' 24'}>
            <path d=${signalPath(samples, width)} fill="none" stroke="currentColor" stroke-width="1.5"
              vector-effect="non-scaling-stroke"></path>
          </svg></div>`;
      })}</div>`);
  }

  private select(program: boolean, pinned?: number) {
    this.showProgram = program;
    this.pinned = pinned;
    this.revision++;
    if (this.showing('memory')) void this.readMemory();
  }

  private tools(region: Region, page: Page, capacity: number) {
    const display = memoryRegion(this.runner, this.state.apple2.displayHires);
    return html`
      ${this.image && display ? html`<span class="preview-switch">
        <button type="button" aria-pressed=${this.showProgram} title="Show program RAM and follow execution"
          @click=${() => this.select(true)}>Program</button>
        <button type="button" aria-pressed=${!this.showProgram} title=${'Show ' + display.name}
          @click=${() => this.select(false, 0)}>${display.short}</button>
      </span>` : isSerial(this.runner) && this.pinned != null
        ? html`<button type="button" @click=${() => this.select(true)}>Follow PC</button>`
        : html`<span class="preview-caption">${region.name}</span>`}
      ${button('previous', 'Previous memory page', () => this.select(this.showProgram, page.offset - capacity), !page.previous)}
      ${button('next', 'Next memory page', () => this.select(this.showProgram, page.offset + capacity), !page.next)}`;
  }

  // A worker may still be advancing. Read after its accepted boundary, and
  // coalesce further requests into one trailing read of the latest page.
  private async readMemory() {
    const sim = this.active;
    const image = this.showProgram ? this.image : undefined;
    const region = memoryRegion(this.runner, this.state.apple2.displayHires, image, sim?.processorVariant);
    if (!sim?.memory_read || !region) {
      this.panel('memory', null, sim ? 'This model has no addressable memory.' : 'Load a machine to inspect memory.');
      return;
    }
    if (this.reading) {
      this.reading.queued = true;
      return;
    }
    const request = this.reading = { queued: false };
    const revision = this.revision;
    const current = () => this.showing('memory') && this.active === sim && this.revision === revision &&
      this.generation === sim.generation && this.image === this.runtime.program?.image;
    try {
      if (sim.pendingAdvance) await sim.pendingAdvance;
      if (!current()) return;
      const pcs = programCounters(this.runner, sim, this.runtime.program);
      const capacity = this.columns * this.rows;
      const page = addressWindow(region, capacity, pcs, this.pinned);
      const data = await sim.memory_read(page.address, page.length, { mapped: false });
      if (!current()) return;
      const mask = !image && region.address === 0x400 ? 0x7f : 0xff;
      this.panel('memory', this.tools(region, page, capacity), data.length === page.length
        ? memoryTable(page, this.columns, this.rows, data, pcs, mask) : 'No bytes available in this window.');
    } catch {
      if (current()) this.panel('memory', null, 'Unable to read memory from this machine.');
    } finally {
      if (this.reading === request) {
        this.reading = undefined;
        if (request.queued && this.showing('memory')) void this.readMemory();
      }
    }
  }
}
