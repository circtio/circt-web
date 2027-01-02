import { LitElement, html, nothing, type TemplateResult } from 'lit';
import { formatValue } from '../../../core/lib/numeric_utils';
import { eventTotal, systemComponents, type SystemComponent } from '../../ao486/system_activity';
import type { BoardHistory } from '../../overview/lib/history';
import type { HierarchyActivity } from '../lib/hierarchy_activity';
import { hierarchyBlocks, hierarchyLabel, hierarchyModule, hierarchyPath, hierarchySearch,
  hierarchyTotals, isAo486Board } from '../lib/hierarchy';
import { hasHierarchySource } from '../lib/hierarchy_source';
import type { ComponentModel, ComponentNode, ComponentSignal, ExplorerStateLike } from '../lib/types';
import { hierarchyStyles, icon, panelStyles } from './hierarchy_style';
import './hierarchy_source';

const roles = new Map([
  ['global_regs', 'System state'], ['exception', 'Fault handling'], ['fetch', 'Instruction stream'],
  ['sparc_exu', 'Integer execution'], ['sparc_ifu', 'Instruction fetch'], ['lsu', 'Load and store'],
  ['sparc_ffu', 'Floating-point front end'], ['sparc_exu_alu', 'Arithmetic and logic'], ['bw_r_irf', 'Integer register file'],
  ['decode', 'Opcode & prefix'], ['microcode', 'Micro-ops'], ['read', 'Operand read'], ['write', 'Register commit'],
  ['execute_shift', 'Shifts & rotates'], ['execute_multiply', 'Integer product'], ['execute_divide', 'Quotient & remainder'],
  ['execute_offset', 'Stack address'], ['execute_commands', 'Result selection'], ['prefetch_fifo', 'Instruction bytes'],
  ['icache', 'Instruction cache'], ['tlb', 'Address translation'], ['avalon_mem', 'Bus access']
]);
const deviceTones = ['blue', 'violet', 'violet', 'cyan', 'cyan', 'amber', 'amber', 'amber', 'green',
  'cyan', 'cyan', 'cyan', 'green', 'green', 'pink', 'pink', 'pink', 'pink'];
// Large flattened CPUs expose thousands of nets. Read only the visible
// page on each simulation poll, retaining a stable selection across pages.
const signalsPerPage = 24;
const countFormat = new Intl.NumberFormat('en-US');
const children = (model: ComponentModel, node: ComponentNode) =>
  hierarchyBlocks(model, node).filter(n => n.kind !== 'signal-group');

type ReadSignal = (signal: ComponentSignal) => unknown;

export class RhdlHierarchy extends LitElement {
  static styles = [panelStyles, hierarchyStyles];
  private session!: ExplorerStateLike;
  private read!: ReadSignal;
  private select!: (id: string) => void;
  private model?: ComponentModel | null;
  private root!: ComponentNode;
  private scope!: ComponentNode;
  private selected!: ComponentNode;
  private signal?: ComponentSignal;
  private totals?: ReturnType<typeof hierarchyTotals>;
  private board?: BoardHistory;
  private activity?: HierarchyActivity;
  private toggleActivity?: () => void;
  private lastPaint = -Infinity;
  private search = false;
  private query = '';
  private pinFilter = '';
  private searchResults: ComponentNode[] = [];
  private page = 0;
  private pins = false;
  private ddr = false;
  private reader = false;
  private pendingSource = false;
  private target?: number | string;
  private readonly probes = new WeakMap<ComponentNode, ComponentSignal | null>();

  private get compact() { return this.hasAttribute('compact'); }
  private get pageSize() { return this.compact || this.reader ? 9 : 16; }

  setSession(state: ExplorerStateLike, read: ReadSignal, select: (id: string) => void) {
    this.session = state;
    this.read = read;
    this.select = select;
  }

  setActivity(data: { board?: BoardHistory; activity?: HierarchyActivity; toggle?: () => void }) {
    this.board = data.board;
    this.activity = data.activity;
    this.toggleActivity = data.toggle;
    this.requestUpdate();
  }

  refreshActivity() {
    const now = performance.now();
    if (this.session.running && now - this.lastPaint < 80) return;
    this.lastPaint = now;
    this.requestUpdate();
  }

  private resetModel() {
    const model = this.session.components.model;
    if (this.model === model) return;
    this.model = model;
    this.reader = this.search = this.pins = this.ddr = this.pendingSource = false;
    this.searchResults = [];
    this.query = this.pinFilter = '';
    this.signal = this.target = undefined;
    this.page = 0;
    if (model?.rootId) {
      this.root = this.scope = this.selected = model.nodes.get(model.rootId)!;
      this.totals = hierarchyTotals(model);
    }
  }

  refreshHierarchy() {
    this.resetModel();
    const id = this.session.components.selectedNodeId;
    if (!this.compact && id && this.model && this.selected.id !== id) this.showNode(id);
    // A fast drill-down can reach a leaf while the HDL archive is loading.
    // Only finish that request if the user has not picked another view.
    if (this.pendingSource && this.model && hasHierarchySource(this.session, this.selected)) {
      this.pendingSource = this.pins = false;
      this.reader = true;
      this.revealSelection();
      this.revealBlock();
    }
    this.requestUpdate();
  }

  /** Called by System's device map and by "Show in hierarchy". */
  showNode(nodeId: string, signalName?: string, pins?: boolean) {
    if (!this.session) return;
    this.resetModel();
    const node = this.model?.nodes.get(nodeId);
    if (!node) return;
    this.navigate(node, false);
    if (signalName) {
      this.signal = node.signals.find(s => s.name === signalName || s.liveName === signalName);
      this.pins = !!this.signal;
      this.ddr = isAo486Board(node) && signalName.startsWith('DDRAM_');
    }
    if (pins != null) this.pins = pins;
    if (signalName || pins != null) this.revealSelection();
  }

  // Carry a device's representative pin into the schematic or source while
  // keeping its internal modules accessible. Host interfaces open their pins.
  showDevice(nodeId: string, signalName?: string, cpu = false) {
    this.showNode(nodeId, signalName);
    if (!this.model || this.selected.id !== nodeId) return;
    if ((cpu || this.selected.parentId) && children(this.model, this.selected).length) {
      this.pins = false;
      this.revealSelection();
    }
  }

  openHierarchy() {
    this.emit('hierarchy-open');
  }

  showSource(nodeId: string, target?: number | string) {
    this.showNode(nodeId, typeof target === 'string' ? target : undefined);
    if (!this.model || this.selected.id !== nodeId) return;
    // A schematic port belongs to its module, even when System groups
    // these pins under the source-less host memory interface.
    this.reader = true;
    this.ddr = this.pins = false;
    this.target = target;
    this.revealSelection();
  }

  private revealSelection() {
    const list = children(this.model!, this.scope);
    if (this.pins || !list.length) {
      const index = this.signal ? this.filteredSignals.indexOf(this.signal) : 0;
      this.page = Math.max(0, Math.floor(index / signalsPerPage));
    } else {
      this.page = Math.max(0, Math.floor(list.indexOf(this.selected) / this.pageSize));
    }
    this.requestUpdate();
  }

  private lastTrail?: ComponentNode;
  protected updated() {
    const path = this.pins ? this.selected : this.scope;
    if (path !== this.lastTrail) {
      const trail = this.renderRoot.querySelector('.trail');
      if (trail) trail.scrollLeft = trail.scrollWidth;
      this.lastTrail = path;
    }
  }

  private navigate(node: ComponentNode, openSource: boolean) {
    const model = this.model!;
    const hasChildren = children(model, node).length > 0;
    this.scope = hasChildren || !node.parentId ? node : model.nodes.get(node.parentId)!;
    this.selected = node;
    this.select(node.id);
    this.search = this.ddr = false;
    this.query = this.pinFilter = '';
    this.searchResults = [];
    this.signal = this.target = undefined;
    const source = hasHierarchySource(this.session, node);
    this.reader = !this.compact && openSource && source;
    this.pendingSource = !this.compact && openSource && !source;
    this.pins = !hasChildren && (this.compact || !source);
    this.revealSelection();
    this.revealBlock();
  }

  private revealBlock() {
    void this.updateComplete.then(() => {
      const blocks = this.renderRoot.querySelector('.blocks');
      if (!blocks) return;
      blocks.scrollTop = 0;
      const chosen = blocks.querySelector('[aria-pressed=true]');
      if (!chosen) return;
      const view = blocks.getBoundingClientRect();
      const rect = chosen.getBoundingClientRect();
      if (rect.bottom > view.bottom) blocks.scrollTop = rect.top - view.top - 8;
    });
  }

  private changePage(delta: number) {
    this.page += delta;
    this.requestUpdate();
    this.revealBlock();
  }

  private drill(node: ComponentNode) {
    if (this.compact && node === this.root) {
      this.emit('hierarchy-root');
      return;
    }
    this.navigate(node, this.reader || !children(this.model!, node).length);
  }

  private emit(type: string) {
    this.dispatchEvent(new CustomEvent(type, {
      bubbles: true, composed: true,
      detail: { nodeId: this.selected.id, signalName: this.signal?.name, liveName: this.signal?.liveName, pins: this.pins }
    }));
  }

  private openDdr() {
    this.navigate(this.root, false);
    this.ddr = this.pins = true;
    this.signal = this.root.signals.find(s => s.name === 'DDRAM_ADDR');
  }

  private closeSource() {
    this.reader = false;
    this.target = undefined;
    this.revealSelection();
  }

  private toggleSource() {
    if (this.compact) this.emit('hierarchy-source');
    else if (this.reader) this.closeSource();
    else {
      this.reader = true;
      this.target = this.signal?.name;
      this.revealSelection();
    }
  }

  private togglePins() {
    this.pendingSource = false;
    this.pins = !this.pins;
    this.ddr = this.search = false;
    this.query = this.pinFilter = '';
    this.searchResults = [];
    this.revealSelection();
    this.revealBlock();
  }

  private toggleSearch() {
    this.pendingSource = false;
    this.search = !this.search;
    this.query = '';
    this.searchResults = [];
    this.revealSelection();
    this.revealBlock();
    if (this.search) void this.updateComplete.then(() => this.renderRoot.querySelector('input')?.focus());
  }

  private input(event: Event) {
    this.query = (event.target as HTMLInputElement).value;
    this.searchResults = this.query.trim() ? hierarchySearch(this.model!, this.query) : [];
    this.page = 0;
    if (this.query.trim()) this.requestUpdate();
    else this.revealSelection();
    this.revealBlock();
  }

  private keyboard(event: KeyboardEvent) {
    if (event.key !== 'Escape') return;
    if (this.search) this.toggleSearch();
    else if (this.reader) this.closeSource();
    else if (this.pins) this.togglePins();
  }

  private preview(node: ComponentNode) {
    if (!this.probes.has(node)) {
      const candidates = node.signals.filter(s => s.liveName && !/^(?:clk|clock|rst|reset)/i.test(s.name));
      const output = candidates.find(s => s.direction?.startsWith('out') && this.read(s) != null);
      this.probes.set(node, output ?? candidates.find(s => this.read(s) != null) ?? null);
    }
    const signal = this.probes.get(node);
    const value = signal && this.read(signal);
    return signal && value != null ? signal.name + ' ' + formatValue(value, signal.width) : '';
  }

  private plot(path: string) {
    const history = this.activity?.get(path);
    if (!history) return nothing;
    const detail = 'Sampled changes over 6 s · ' + history.names.join(', ');
    return html`<svg class="plot history" viewBox="0 0 192 28" preserveAspectRatio="none"
        role="img" aria-label=${detail}>
      <title>${detail}</title>
      <path stroke="currentColor" stroke-width="3" d=${history.path()}></path>
    </svg>`;
  }

  private block(node: ComponentNode, tone = '', wide = false, description?: string) {
    const next = children(this.model!, node).length;
    const source = hasHierarchySource(this.session, node);
    const name = hierarchyLabel(node);
    const label = (next ? 'Open ' : source ? 'Select ' : 'Inspect ') + name;
    const summary = description || this.activity?.progress(node.path) || roles.get(hierarchyModule(node)) || this.preview(node)
      || (next ? next + (next === 1 ? ' instance' : ' instances') : hierarchyModule(node));
    return html`<button class=${'block ' + tone + (wide ? ' wide' : '')}
        title=${node.path} aria-label=${label} data-block=${node.name} aria-pressed=${this.selected === node}
        ?data-active=${this.activity?.active.has(node.path)}
        @click=${() => this.drill(node)}>
      <span class="row label"><span>${name}</span>${next ? icon('right') : source ? icon('code') : nothing}</span>
      <span class="row sub">${summary}</span>
      ${this.plot(node.path)}
    </button>`;
  }

  private device(device: SystemComponent, node: ComponentNode, tone: string) {
    const ddr = device.id === 'ddr';
    const label = ddr ? device.label : hierarchyLabel(node);
    const count = this.board?.activity?.[device.id].value;
    const summary = count == null ? label : label + ' · ' + eventTotal(count, device.unit);
    const next = ddr || children(this.model!, node).length;
    const source = !ddr && hasHierarchySource(this.session, node);
    return html`<button class=${'block device ' + (count === 0 ? 'idle' : tone)}
        aria-label=${summary} title=${summary + '\n' + device.description}
        data-block=${device.id} data-count=${count ?? nothing}
        aria-pressed=${ddr ? this.ddr : node === this.selected}
        @click=${() => ddr ? this.openDdr() : this.drill(node)}>
      <span class="row label"><span>${label}</span>${next ? icon('right') : source ? icon('code') : nothing}</span>
      <span class="row sub">${count == null ? ddr ? 'Host memory' : hierarchyModule(node) : html`
        <span class="mono">${count === 0 ? 'Idle' : countFormat.format(count)}</span>
        <svg class="plot" viewBox="0 0 192 28" preserveAspectRatio="none" aria-hidden="true">
          <path stroke="currentColor" stroke-width="3" d=${this.board?.path(device.id) || ''}></path>
        </svg>`}
      </span>
    </button>`;
  }

  private devices(list: ComponentNode[]) {
    const byPath = new Map(list.map(n => [n.path, n]));
    byPath.set('top', this.root);
    return html`<div class="devices">${systemComponents.map((device, index) => {
      const node = byPath.get(device.path);
      byPath.delete(device.path);
      return node ? this.device(device, node, deviceTones[index]) : nothing;
    })}${Array.from(byPath.values(), node => this.block(node))}</div>`;
  }

  private group(node: ComponentNode, content: TemplateResult, tone = '') {
    const name = hierarchyLabel(node);
    return html`<section class=${'cluster ' + tone}>
      <button class="group-title" data-block=${node.name} aria-label=${'Open ' + name} @click=${() => this.drill(node)}>
        ${name} ${icon('right')}
      </button>${content}
    </section>`;
  }

  private stages(node: ComponentNode) {
    const stages = children(this.model!, node);
    const [fetch, decode, microcode, read, execute, write, ...extra] = stages;
    if (stages.slice(0, 6).map(hierarchyModule).join() !== 'fetch,decode,microcode,read,execute,write') {
      return this.sheet(stages);
    }
    const units = children(this.model!, execute);
    return html`<div class="stages">
      <div class="phase">${this.block(fetch)}${this.block(decode)}${this.block(microcode)}</div>
      ${this.block(read, 'cyan')}
      ${this.group(execute, html`<div class="units">${units.map(unit =>
        this.block(unit, 'amber', hierarchyModule(unit) === 'execute_commands'))}</div>`, 'amber')}
      ${this.block(write, 'green')}${extra.map(child => this.block(child))}
    </div>`;
  }

  private cpu(list: ComponentNode[]) {
    const [pipeline, memory, ...side] = list;
    const units = children(this.model!, memory);
    return html`<div class="chip-body">
      ${this.group(pipeline, this.stages(pipeline))}
      ${this.group(memory, html`<div class="mem-units">
        ${units.slice(0, 4).map(unit => this.block(unit, 'violet'))}
        ${units.length > 4 ? html`<button class="all-link" @click=${() => this.drill(memory)}>
          All ${units.length} modules ${icon('right')}</button>` : nothing}
      </div>`, 'violet')}
      <div class="side">${side.map((node, i) => this.block(node, i ? 'green' : 'cyan'))}</div>
    </div>`;
  }

  private sheet(list: ComponentNode[], search = false) {
    if (!list.length) return html`<div class="empty">No matching components or signals</div>`;
    const size = this.pageSize;
    const start = Math.min(this.page, Math.floor((list.length - 1) / size)) * size;
    const visible = list.slice(start, start + size);
    const execute = !search && hierarchyModule(this.scope) === 'execute';
    const style = execute ? 'execution' : visible.length === 1 ? 'single' :
      visible.length <= 4 ? 'small' : visible.length <= 9 ? 'medium' : '';
    const tint = ['blue', 'cyan', 'violet', 'green'];
    return html`<div class=${'sheet ' + style}>${visible.map((node, i) =>
      this.block(node, execute ? 'amber' : tint[i % tint.length],
        execute && hierarchyModule(node) === 'execute_commands', search ? node.path : undefined))}
    </div>${list.length > size ? this.pager('components', start, size, list.length) : nothing}`;
  }

  private pager(kind: 'components' | 'signals', start: number, size: number, count: number) {
    return html`<div class="row pager">
      ${kind === 'signals' ? html`<input type="search" aria-label="Filter signals" placeholder="Filter signals"
          .value=${this.pinFilter} @input=${this.filterPins}>` : nothing}
      <span>${count ? (start + 1) + '–' + Math.min(count, start + size) + ' of ' + count : '0 matches'}</span>
      <div class="end">
        <button aria-label=${'Previous ' + kind} ?disabled=${start === 0}
          @click=${() => this.changePage(-1)}>${icon('left')}</button>
        <button aria-label=${'Next ' + kind} ?disabled=${start + size >= count}
          @click=${() => this.changePage(1)}>${icon('right')}</button>
      </div></div>`;
  }

  private blocks(list: ComponentNode[]) {
    if (this.search && this.query.trim()) return this.sheet(this.searchResults, true);
    if (isAo486Board(this.scope)) return this.devices(list);
    if (hierarchyModule(this.scope) === 'ao486' && hierarchyModule(list[0]) === 'pipeline' &&
        list[1] && hierarchyModule(list[1]) === 'memory') return this.cpu(list);
    if (hierarchyModule(this.scope) === 'pipeline') return this.stages(this.scope);
    return this.sheet(list);
  }

  private get visibleSignals() {
    return this.ddr ? this.root.signals.filter(s => s.name.startsWith('DDRAM_')) : this.selected.signals;
  }

  private get filteredSignals() {
    const query = this.pinFilter.trim().toLowerCase();
    return query ? this.visibleSignals.filter(s => s.name.toLowerCase().includes(query)) : this.visibleSignals;
  }

  private filterPins(event: Event) {
    this.pinFilter = (event.target as HTMLInputElement).value;
    this.revealSelection();
    this.revealBlock();
  }

  private signalBlocks(signals: ComponentSignal[]) {
    if (!signals.length) return html`<div class="empty">${this.pinFilter ? 'No matching signals.' : 'No signals declared for this block.'}</div>`;
    return html`<div class="pins">${signals.map(signal => {
      const value = this.read(signal);
      const output = signal.direction?.startsWith('out');
      return html`<button class=${'block pin ' + (output ? 'green' : signal.direction ? 'cyan' : 'violet')}
          data-signal=${signal.name} aria-pressed=${signal === this.signal} title=${signal.fullName}
          @click=${() => { this.pendingSource = false; this.signal = signal; this.target = signal.name; this.requestUpdate(); }}>
        <span class="row label">${signal.name}</span>
        <span class="row sub">
          ${signal.direction || signal.kind} · ${signal.width} ${signal.width === 1 ? 'bit' : 'bits'}
          <span class="value">${value == null ? '—' : formatValue(value, signal.width)}</span>
        </span>
      </button>`;
    })}</div>`;
  }

  private trail(node: ComponentNode, count: string) {
    const path = hierarchyPath(this.model!, node);
    const up = path.at(-2);
    const back = () => {
      if (this.ddr && !this.compact) this.navigate(this.root, false);
      else this.drill(up || this.root);
    };
    return html`<div class="bar row hierpath">
      ${up || this.compact || this.ddr ? html`<button class="icon" aria-label="Up one level" @click=${back}>${icon('left')}</button>` : nothing}
      <nav class="row trail" aria-label="Hardware path">
        ${path.map((item, i) => html`${i ? icon('right') : nothing}
          ${item === node && !this.ddr ? html`<b aria-current="location">${hierarchyLabel(item)}</b>` :
            html`<button class="crumb" title=${item.path} aria-label=${hierarchyLabel(item)} @click=${() => this.drill(item)}>
              ${i ? hierarchyLabel(item) : html`${icon('board')}<span class="root-name">${hierarchyLabel(item)}</span>`}
            </button>`}`)}
        ${this.ddr ? html`${icon('right')}<b>DDR RAM</b>` : nothing}
      </nav>
      ${!this.ddr && !isAo486Board(node) ? this.plot(node.path) : nothing}
      <small class="end">${count}</small>
    </div>`;
  }

  private toolbar(reader: boolean) {
    return html`<header class="row toolbar">
      ${icon('tiles')}<b>Hierarchy</b><small>Block diagram</small>
      <div class="end">
        ${this.toggleActivity ? html`
          <button class="switch" role="switch" aria-checked=${!!this.activity}
            title="Sample block changes over the last six seconds of running time" @click=${this.toggleActivity}><i></i>Activity</button>` : nothing}
        <button class="icon" title="Find instance, module or signal" aria-label="Find instance, module or signal"
          aria-pressed=${this.search} @click=${this.toggleSearch}>${icon('find')}</button>
        ${this.scope !== this.root || this.ddr || this.pins ? html`
          <button title="Return to board" @click=${() => this.navigate(this.root, false)}>${icon('board')}Board</button>` : nothing}
        ${reader ? nothing : this.schematicLink(true)}
      </div>
    </header>`;
  }

  private schematicLink(full: boolean) {
    const label = full ? 'Show selected block in schematic' : 'Focus in schematic';
    return html`<button aria-label=${label} title=${label} @click=${() => this.emit('hierarchy-schematic')}>
      ${icon('logic')}<span class="action-label">${full ? 'Show in schematic' : 'Schematic'}</span>
    </button>`;
  }

  private detail(reader: boolean, source: boolean) {
    const node = this.selected;
    return html`<div class="row selected-detail">
      <div class="row selected-name"><b>${this.ddr ? 'DDR RAM' : hierarchyLabel(node)}</b>
        <span class="mono">${this.signal?.name || (this.ddr ? 'Host memory' : node.name)}</span>
      </div>
      <div class="end">
        ${this.compact || reader ? this.schematicLink(false) : nothing}
        ${node.signals.length && !this.ddr ? html`<button class="icon" title="Show component signals"
          aria-label="Show component signals" aria-pressed=${this.pins} @click=${this.togglePins}>${icon('signals')}</button>` : nothing}
        ${source ? html`<button class="code-act" aria-label="Show component source" aria-pressed=${reader}
          @click=${this.toggleSource}>${icon('code')}Source</button>` : nothing}
      </div>
    </div>`;
  }

  render() {
    if (!this.model?.rootId) return html`<div class="empty">${this.session?.components.parseError || 'Load a design to explore its hardware.'}</div>`;
    const source = !this.ddr && hasHierarchySource(this.session, this.selected);
    const reader = source && this.reader && !this.compact;
    const list = children(this.model, this.scope);
    const pins = !this.query.trim() && (this.pins || !list.length);
    const signals = pins ? this.filteredSignals : null;
    const start = this.page * signalsPerPage;
    const count = pins ? this.visibleSignals.length + ' signals' :
      isAo486Board(this.scope) ? list.length + 1 + ' devices' : list.length + (list.length === 1 ? ' module' : ' modules');
    return html`
      ${this.compact ? nothing : this.toolbar(reader)}
      <div class=${'hier-wrap' + (reader ? ' with-reader' : '')} @keydown=${this.keyboard}>
        <article class="hier-box">
          ${this.trail(pins ? this.selected : this.scope, count)}
          ${this.search ? html`<div class="row bar search">
            <input type="search" aria-label="Search components and signals" placeholder="Instance, module or signal"
              autocomplete="off" .value=${this.query} @input=${this.input}>
            <button class="icon" aria-label="Close search" @click=${this.toggleSearch}>${icon('close')}</button>
          </div>` : nothing}
          ${signals && !this.search && this.visibleSignals.length > signalsPerPage
            ? this.pager('signals', start, signalsPerPage, signals.length) : nothing}
          <div class="blocks" role="region" tabindex="0" aria-label=${pins ? 'Component signals' : 'Block diagram'}>
            ${signals ? this.signalBlocks(signals.slice(start, start + signalsPerPage)) : this.blocks(list)}
          </div>
          ${this.detail(reader, source)}
        </article>
        ${reader ? html`<rhdl-hierarchy-source .session=${this.session} .node=${this.selected} .target=${this.target}
          @dismiss=${this.closeSource}></rhdl-hierarchy-source>` : nothing}
      </div>
      ${this.compact ? nothing : html`<footer class="row meta">
        ${reader ? html`${icon('code')}Read-only source` : html`${icon('tiles')}${this.totals?.instances}
          ${this.model.mode === 'flat-derived' ? 'derived scopes' : 'instances · ' + this.totals?.modules + ' module types'}`}
      </footer>`}`;
  }
}

if (!customElements.get('rhdl-hierarchy')) customElements.define('rhdl-hierarchy', RhdlHierarchy);
