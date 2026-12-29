import { LitElement, html, css } from 'lit';
import { signalTableStyle } from '../../../core/lib/signal_table_style';
import {
  asRecord,
  type ComponentNode,
  type ExplorerDomRefs
} from '../lib/types';

interface TreeRow {
  nodeId: string;
  depth: number;
  name: string;
  kind: string;
  childCount: number;
  signalCount: number;
  isActive: boolean;
}

interface SignalTableRow {
  name: string;
  width: string;
  value: string;
}

type ValueFormatter = (value: unknown, width?: number) => string;

interface InspectorViewPayload {
  dom: ExplorerDomRefs;
  node: ComponentNode | null;
  parseError: string;
  signalRows: unknown[];
  hiddenSignalCount: number;
  codeTextRhdl: string;
  codeTextVerilog: string;
  title: string;
  metaText: string;
  signalMetaText: string;
  formatValue: ValueFormatter;
}

function normalizeTreeRow(value: unknown): TreeRow | null {
  const row = asRecord(value);
  if (!row) {
    return null;
  }
  const nodeId = String(row.nodeId || '').trim();
  if (!nodeId) {
    return null;
  }
  return {
    nodeId,
    depth: Number(row.depth) || 0,
    name: String(row.name || ''),
    kind: String(row.kind || ''),
    childCount: Number(row.childCount) || 0,
    signalCount: Number(row.signalCount) || 0,
    isActive: row.isActive === true
  };
}

class RhdlComponentTree extends LitElement {
  [key: string]: unknown;
  declare rows: TreeRow[];
  declare parseError: string;
  declare filterText: string;
  static properties = {
    rows: { state: true },
    parseError: { state: true },
    filterText: { state: true }
  };

  static styles = css`
    :host {
      display: block;
      height: clamp(315px, 52dvh, 680px);
      overflow: auto;
      container-type: inline-size;
    }
    .search {
      display: grid;
      grid-template-columns: minmax(0, 1fr) auto;
      gap: 6px;
      margin-bottom: 8px;
      position: sticky;
      top: 0;
      z-index: 1;
      padding-bottom: 6px;
      background: var(--bg-1);
    }
    .search input {
      min-width: 0;
      border: 1px solid var(--border);
      border-radius: 6px;
      background: var(--bg-0);
      color: inherit;
      font-family: var(--mono, monospace);
      font-size: 12px;
      padding: 6px 8px;
    }
    .search button {
      border: 1px solid var(--border);
      border-radius: 6px;
      background: var(--bg-2);
      color: inherit;
      font-family: var(--mono, monospace);
      font-size: 12px;
      padding: 6px 10px;
      cursor: pointer;
    }
    .empty {
      padding: 8px;
      opacity: 0.85;
      font-family: var(--mono, monospace);
      font-size: 12px;
    }
    .tree {
      display: grid;
      gap: 4px;
    }
    button {
      appearance: none;
      border: 1px solid var(--line);
      background: var(--bg-0);
      color: inherit;
      border-radius: 8px;
      min-height: 30px;
      display: grid;
      grid-template-columns: minmax(0, 1fr) auto auto;
      gap: 8px;
      align-items: center;
      width: 100%;
      cursor: pointer;
      text-align: left;
      font-size: 12px;
      font-family: var(--mono, monospace);
    }
    button:hover, .search button:hover { background: var(--hover); }
    button:focus-visible, input:focus-visible { outline: 2px solid var(--focus); outline-offset: -2px; }
    button.active {
      border-color: var(--accent);
      background: var(--accent-bg);
    }
    .kind,
    .count {
      color: var(--muted);
      white-space: nowrap;
    }
    .name { overflow-wrap: anywhere; }
    @container (max-width: 485px) {
      .tree button { grid-template-columns: minmax(0, 1fr) auto; gap: 3px; padding-block: 6px; }
      .name { grid-column: 1 / -1; }
      .kind, .count { font-size: 11px; }
    }
  `;

  constructor() {
    super();
    this.rows = [] as TreeRow[];
    this.parseError = '';
    this.filterText = '';
  }

  setTree(rows: unknown, parseError = '') {
    this.rows = Array.isArray(rows)
      ? rows
        .map((row) => normalizeTreeRow(row))
        .filter((row): row is TreeRow => row !== null)
      : [];
    this.parseError = String(parseError || '');
  }

  setFilter(filterText = '', emit = false) {
    const next = String(filterText || '').trim();
    if (this.filterText === next) {
      return;
    }
    this.filterText = next;
    if (emit) {
      this.dispatchEvent(new CustomEvent('component-filter-change', {
        detail: { filter: next },
        bubbles: true,
        composed: true
      }));
    }
  }

  getFilter() {
    return String(this.filterText || '');
  }

  selectNode(nodeId: unknown) {
    this.dispatchEvent(new CustomEvent('component-select', {
      detail: { nodeId },
      bubbles: true,
      composed: true
    }));
  }

  onFilterInput(event: Event) {
    const target = event.target as HTMLInputElement | null;
    this.setFilter(target?.value || '', true);
  }

  clearFilter() {
    this.setFilter('', true);
  }

  render() {
    const body = this.parseError
      ? html`<div class="empty">${this.parseError}</div>`
      : (this.rows.length
        ? html`
            <div class="tree">
              ${this.rows.map((row: TreeRow) => html`
                <button
                  type="button"
                  class=${row.isActive ? 'active' : ''}
                  style=${`padding-left:min(30%, ${8 + (row.depth * 14)}px)`}
                  aria-pressed=${row.isActive}
                  @click=${() => this.selectNode(row.nodeId)}
                >
                  <span class="name">${row.name}</span>
                  <span class="kind">[${row.kind}]</span>
                  <span class="count">${row.childCount}c ${row.signalCount}s</span>
                </button>
              `)}
            </div>
          `
        : html`<div class="empty">Load valid IR to explore components.</div>`);

    return html`
      <div class="search">
        <input
          type="text"
          aria-label="Search components and signals"
          placeholder="Search components/signals"
          .value=${this.filterText}
          @input=${(event: Event) => this.onFilterInput(event)}
        />
        <button type="button" @click=${() => this.clearFilter()}>Clear</button>
      </div>
      ${body}
    `;
  }
}

class RhdlComponentCodeViewer extends LitElement {
  [key: string]: unknown;
  declare rhdlText: string;
  declare verilogText: string;
  declare view: 'rhdl' | 'verilog';
  static properties = {
    rhdlText: { state: true },
    verilogText: { state: true },
    view: { state: true }
  };

  static styles = css`
    :host {
      display: grid;
      grid-template-columns: minmax(0, 1fr);
      grid-template-rows: auto minmax(0, 1fr);
      gap: 8px;
      min-height: 0;
      height: 100%;
    }
    .header {
      display: flex;
      align-items: center;
      gap: 8px;
      margin: 0;
    }
    .title {
      margin: 0;
      font: 580 13px/1.5 var(--ui, sans-serif);
      color: var(--muted);
    }
    .btn {
      border: 1px solid var(--border);
      border-radius: 6px;
      background: var(--bg-2);
      color: var(--text);
      font-size: 0.75rem;
      padding: 0.28rem 0.6rem;
      cursor: pointer;
      font-family: var(--mono, monospace);
    }
    .btn:hover { background: var(--hover); }
    .btn:focus-visible { outline: 2px solid var(--focus); }
    .btn.active {
      background: var(--accent-bg);
      border-color: var(--accent);
      color: var(--accent);
    }
    pre:focus-visible { outline: 2px solid var(--focus); outline-offset: -2px; }
    pre {
      box-sizing: border-box;
      margin: 0;
      min-height: 0;
      height: 100%;
      max-height: none;
      overflow: auto;
      border: 1px solid var(--line);
      border-radius: 8px;
      padding: 10px;
      font-family: var(--mono, monospace);
      font-size: 0.75rem;
      line-height: 1.55;
      background: var(--bg-0);
      color: var(--text);
      white-space: pre;
    }
  `;

  constructor() {
    super();
    this.rhdlText = 'Select a component to view details.';
    this.verilogText = 'Select a component to view details.';
    this.view = 'rhdl';
  }

  normalizeView(view: unknown) {
    return view === 'verilog' ? 'verilog' : 'rhdl';
  }

  getView() {
    return this.normalizeView(this.view);
  }

  setView(view: unknown, emit = false) {
    const next = this.normalizeView(view);
    if (this.view === next) {
      return;
    }
    this.view = next;
    if (emit) {
      this.dispatchEvent(new CustomEvent('component-code-view-change', {
        detail: { view: next },
        bubbles: true,
        composed: true
      }));
    }
  }

  setCodeTexts({ rhdl = '', verilog = '' }: { rhdl?: string; verilog?: string } = {}) {
    this.rhdlText = String(rhdl || '');
    this.verilogText = String(verilog || '');
  }

  render() {
    const view = this.getView();
    const text = view === 'verilog' ? this.verilogText : this.rhdlText;
    return html`
      <div class="header">
        <h2 class="title">Source</h2>
        <button
          type="button"
          class=${`btn${view === 'rhdl' ? ' active' : ''}`}
          aria-pressed=${view === 'rhdl'}
          @click=${() => this.setView('rhdl', true)}
        >Ruby</button>
        <button
          type="button"
          class=${`btn${view === 'verilog' ? ' active' : ''}`}
          aria-pressed=${view === 'verilog'}
          @click=${() => this.setView('verilog', true)}
        >Verilog</button>
      </div>
      <pre role="region" tabindex="0" aria-label=${view === 'verilog' ? 'Verilog source' : 'Ruby source'}>${text}</pre>
    `;
  }
}

class RhdlComponentSignalTable extends LitElement {
  [key: string]: unknown;
  declare rows: SignalTableRow[];
  declare hiddenSignalCount: number;
  static properties = {
    rows: { state: true },
    hiddenSignalCount: { state: true }
  };

  static styles = signalTableStyle;

  constructor() {
    super();
    this.rows = [] as SignalTableRow[];
    this.hiddenSignalCount = 0;
  }

  setSignals(signalRows: unknown, hiddenSignalCount: unknown, formatValue: unknown) {
    const formatter: ValueFormatter = typeof formatValue === 'function'
      ? (formatValue as ValueFormatter)
      : (value: unknown) => String(value ?? '');
    const rows = Array.isArray(signalRows) ? signalRows : [];
    this.rows = rows.map((signal): SignalTableRow => {
      const signalRecord = asRecord(signal) || {};
      return {
        name: String(signalRecord.fullName || signalRecord.name || ''),
        width: String(signalRecord.width || 1),
        value:
          signalRecord.value == null
            ? '-'
            : formatter(signalRecord.value, Number(signalRecord.width) || 1)
      };
    });
    this.hiddenSignalCount = Math.max(0, Number(hiddenSignalCount) || 0);
  }

  render() {
    return html`
      <table class="component-signal-table">
        <thead>
          <tr>
            <th>Signal</th>
            <th>Width</th>
            <th>Value</th>
          </tr>
        </thead>
        <tbody>
          ${this.rows.map((row: SignalTableRow) => html`
            <tr>
              <td>${row.name}</td>
              <td>${row.width}</td>
              <td>${row.value}</td>
            </tr>
          `)}
          ${this.hiddenSignalCount > 0 ? html`
            <tr>
              <td colspan="3">${`... ${this.hiddenSignalCount} additional signals not shown`}</td>
            </tr>
          ` : ''}
        </tbody>
      </table>
    `;
  }
}

if (!customElements.get('rhdl-component-tree')) {
  customElements.define('rhdl-component-tree', RhdlComponentTree);
}
if (!customElements.get('rhdl-component-signal-table')) {
  customElements.define('rhdl-component-signal-table', RhdlComponentSignalTable);
}
if (!customElements.get('rhdl-component-code-viewer')) {
  customElements.define('rhdl-component-code-viewer', RhdlComponentCodeViewer);
}

export function renderComponentTreeRows(
  dom: ExplorerDomRefs,
  treeRows: unknown,
  parseError: string
) {
  const element = dom.componentTree;
  if (!element) {
    return;
  }
  if (typeof element.setTree === 'function') {
    element.setTree(treeRows, parseError);
  }
}

export function renderInspectorSignals(
  dom: ExplorerDomRefs,
  { signalRows, hiddenSignalCount, formatValue }: Pick<InspectorViewPayload, 'signalRows' | 'hiddenSignalCount' | 'formatValue'>
) {
  dom.componentSignalBody?.setSignals?.(signalRows, hiddenSignalCount, formatValue);
}

export function renderComponentInspectorView({
  dom,
  node,
  parseError,
  signalRows,
  hiddenSignalCount,
  codeTextRhdl,
  codeTextVerilog,
  title,
  metaText,
  signalMetaText,
  formatValue
}: InspectorViewPayload) {
  if (!dom.componentTitle || !dom.componentMeta || !dom.componentSignalBody || !dom.componentCode) {
    return;
  }

  if (!node) {
    dom.componentTitle.textContent = 'Component Details';
    dom.componentMeta.textContent = parseError || 'Load IR to inspect components.';
    if (dom.componentSignalMeta) {
      dom.componentSignalMeta.textContent = parseError || '';
    }
    if (typeof dom.componentSignalBody.setSignals === 'function') {
      dom.componentSignalBody.setSignals([], 0, formatValue);
    }
    if (typeof dom.componentCode.setCodeTexts === 'function') {
      dom.componentCode.setCodeTexts({
        rhdl: 'Select a component to view details.',
        verilog: 'Select a component to view details.'
      });
    } else {
      dom.componentCode.textContent = 'Select a component to view details.';
    }
    return;
  }

  dom.componentTitle.textContent = String(title || node.name || 'Component Details');
  dom.componentMeta.textContent = String(metaText || '');
  if (dom.componentSignalMeta) {
    dom.componentSignalMeta.textContent = String(signalMetaText || '');
  }

  renderInspectorSignals(dom, { signalRows, hiddenSignalCount, formatValue });

  if (typeof dom.componentCode.setCodeTexts === 'function') {
    dom.componentCode.setCodeTexts({
      rhdl: String(codeTextRhdl || ''),
      verilog: String(codeTextVerilog || '')
    });
  } else {
    dom.componentCode.textContent = String(codeTextRhdl || '');
  }
}
