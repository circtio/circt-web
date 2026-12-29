import { LitElement, html, css } from 'lit';
import { asRecord, type ExplorerDomRefs } from '../lib/types';

function ellipsizeText(value: unknown, maxLen = 88) {
  const text = String(value ?? '');
  if (text.length <= maxLen) {
    return text;
  }
  return `${text.slice(0, Math.max(0, maxLen - 3))}...`;
}

type ValueFormatter = (value: unknown, width?: number) => string;

interface LiveSignalRow {
  name: string;
  value: string;
  matchesHighlight: boolean;
  netId: string;
}

interface ConnectionRow {
  type: string;
  source: string;
  target: string;
  details: string;
}

class RhdlComponentLiveSignals extends LitElement {
  [key: string]: unknown;
  declare rows: LiveSignalRow[];
  declare highlightLabel: string;
  declare highlightMissing: boolean;
  declare extraSignals: number;
  static properties = {
    rows: { state: true },
    highlightLabel: { state: true },
    highlightMissing: { state: true },
    extraSignals: { state: true }
  };

  static styles = css`
    :host {
      display: block;
      background: var(--bg-0);
      border: 1px solid var(--line);
      border-radius: 8px;
      max-height: 28vh;
      overflow: auto;
      color: var(--text);
      font: 12px/1.5 var(--mono, monospace);
    }
    .empty { padding: 8px; color: var(--muted); }
    .row {
      display: grid;
      grid-template-columns: minmax(0, 1fr) auto;
      gap: 8px;
      align-items: center;
      padding: 6px 10px;
      border-bottom: 1px solid var(--line);
    }
    .row.highlight { background: var(--bg-2); box-shadow: inset 3px 0 var(--accent); }
    .name {
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    button {
      background: none;
      border: 0;
      padding: 0;
      font: inherit;
      color: inherit;
      text-align: left;
      cursor: pointer;
    }
    button:hover, button:focus-visible { color: var(--accent); text-decoration: underline; }
    .value { white-space: nowrap; color: var(--accent); }
  `;

  constructor() {
    super();
    this.rows = [] as LiveSignalRow[];
    this.highlightLabel = '';
    this.highlightMissing = false;
    this.extraSignals = 0;
  }

  setData(data: unknown, formatValue: unknown) {
    const formatter: ValueFormatter = typeof formatValue === 'function'
      ? (formatValue as ValueFormatter)
      : (value: unknown) => String(value ?? '');
    const dataRecord = asRecord(data) || {};
    const signals = Array.isArray(dataRecord.signals) ? dataRecord.signals : [];
    const rows = signals.map((signal): LiveSignalRow => {
      const signalRecord = asRecord(signal) || {};
      return {
        netId: String(signalRecord.netId || ''),
        name: String(signalRecord.fullName || signalRecord.name || ''),
        value:
          signalRecord.value == null
            ? '—'
            : formatter(signalRecord.value, Number(signalRecord.width) || 1),
        matchesHighlight: signalRecord.matchesHighlight === true
      };
    });
    if (rows.length !== this.rows.length || rows.some((row, i) => {
      const old = this.rows[i];
      return row.name !== old.name || row.netId !== old.netId ||
        row.value !== old.value || row.matchesHighlight !== old.matchesHighlight;
    })) this.rows = rows;
    this.highlightLabel = String(dataRecord.highlightLabel || '');
    this.highlightMissing = !!(dataRecord.highlight && Number(dataRecord.highlightedRows || 0) === 0 && this.highlightLabel);
    this.extraSignals = Math.max(0, Number(dataRecord.extraSignals || 0));
  }

  render() {
    if (!this.rows.length && !this.highlightMissing && this.extraSignals === 0) {
      return html`<div class="empty">No live signals to display.</div>`;
    }
    return html`
      ${this.rows.map((row: LiveSignalRow) => html`
        <div class=${`row${row.matchesHighlight ? ' highlight' : ''}`}>
          ${row.netId ? html`<button class="name" type="button" title=${'Locate ' + row.name}
            @click=${() => this.dispatchEvent(new CustomEvent('schematic-probe', {
              detail: row.netId, bubbles: true, composed: true
            }))}>${row.name}</button>` : html`<span class="name" title=${row.name}>${row.name}</span>`}
          <span class="value" title=${row.value === '—' ? 'Unavailable on this backend' : ''}>${row.value}</span>
        </div>
      `)}
      ${this.highlightMissing ? html`
        <div class="row">
          <span class="name">${this.highlightLabel}</span>
          <span class="value">-</span>
        </div>
      ` : ''}
      ${this.extraSignals > 0 ? html`
        <div class="row">
          <span class="name">${this.extraSignals} additional signals</span>
          <span class="value">...</span>
        </div>
      ` : ''}
    `;
  }
}

class RhdlComponentConnections extends LitElement {
  [key: string]: unknown;
  declare rows: ConnectionRow[];
  declare hiddenCount: number;
  static properties = {
    rows: { state: true },
    hiddenCount: { state: true }
  };

  static styles = css`
    :host {
      display: block;
      color: var(--text);
      background: var(--bg-0);
      font: 12px/1.5 var(--mono, monospace);
    }
    table {
      width: 100%;
      min-width: 620px;
      border-spacing: 0;
      table-layout: fixed;
    }
    th, td {
      border-bottom: 1px solid var(--line);
      padding: 6px 10px;
      text-align: left;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    th {
      position: sticky;
      top: 0;
      color: var(--muted);
      background: var(--bg-2);
      font-weight: 500;
    }
    th:first-child { width: 5.6rem; }
    .empty { padding: 8px; color: var(--muted); }
  `;

  constructor() {
    super();
    this.rows = [] as ConnectionRow[];
    this.hiddenCount = 0;
  }

  setConnections(rows: unknown, hiddenCount = 0) {
    this.rows = Array.isArray(rows)
      ? rows.map((row): ConnectionRow => {
        const rowRecord = asRecord(row) || {};
        return {
          type: String(rowRecord.type || ''),
          source: String(rowRecord.source || ''),
          target: String(rowRecord.target || ''),
          details: String(rowRecord.details || '')
        };
      })
      : [];
    this.hiddenCount = Math.max(0, Number(hiddenCount) || 0);
  }

  clear() {
    this.rows = [];
    this.hiddenCount = 0;
  }

  render() {
    if (!this.rows.length) {
      return html`<div class="empty">No explicit wire/port connections available for this component.</div>`;
    }

    return html`
      <table class="component-connection-table">
        <thead>
          <tr>
            <th>Type</th>
            <th>Source</th>
            <th>Target</th>
            <th>Details</th>
          </tr>
        </thead>
        <tbody>
          ${this.rows.map((row: ConnectionRow) => html`
            <tr>
              <td>${row.type}</td>
              <td title=${row.source}>${ellipsizeText(row.source)}</td>
              <td title=${row.target}>${ellipsizeText(row.target)}</td>
              <td title=${row.details}>${ellipsizeText(row.details)}</td>
            </tr>
          `)}
          ${this.hiddenCount > 0 ? html`
            <tr>
              <td colspan="4">${`... ${this.hiddenCount} additional connections not shown`}</td>
            </tr>
          ` : ''}
        </tbody>
      </table>
    `;
  }
}

if (!customElements.get('rhdl-component-live-signals')) {
  customElements.define('rhdl-component-live-signals', RhdlComponentLiveSignals);
}
if (!customElements.get('rhdl-component-connections')) {
  customElements.define('rhdl-component-connections', RhdlComponentConnections);
}

export function renderComponentLiveSignalsView(
  dom: ExplorerDomRefs,
  data: unknown,
  formatValue: unknown
) {
  const element = dom.componentLiveSignals;
  if (!element || typeof element.setData !== 'function') {
    return;
  }
  element.setData(data, formatValue);
}

export function renderComponentConnectionsView(
  dom: ExplorerDomRefs,
  metaText: unknown,
  rows: unknown,
  hiddenCount = 0
) {
  if (!dom.componentConnectionMeta || !dom.componentConnectionBody) {
    return;
  }

  dom.componentConnectionMeta.textContent = String(metaText || '');
  if (typeof dom.componentConnectionBody.setConnections === 'function') {
    dom.componentConnectionBody.setConnections(rows, hiddenCount);
  }
}

export function clearComponentConnectionsView(dom: ExplorerDomRefs, metaText: unknown) {
  if (!dom.componentConnectionMeta || !dom.componentConnectionBody) {
    return;
  }
  dom.componentConnectionMeta.textContent = String(metaText || '');
  if (typeof dom.componentConnectionBody.clear === 'function') {
    dom.componentConnectionBody.clear();
  }
}
