import { LitElement, html, css } from 'lit';
import { signalTableStyle } from '../../../core/lib/signal_table_style';

class RhdlWatchTable extends LitElement {
  [key: string]: Unsafe;
  static properties = {
    rows: { state: true }
  };

  static styles = signalTableStyle;

  constructor() {
    super();
    this.rows = [];
  }

  setRows(rows: Unsafe, formatValue: Unsafe) {
    const formatter = typeof formatValue === 'function' ? formatValue : (value: Unsafe) => String(value ?? '');
    this.rows = (rows || []).map((row: Unsafe) => ({
      ...row,
      renderedValue: formatter(row.value, row.width)
    }));
  }

  render() {
    return html`
      <table class="watch-values-table">
        <thead>
          <tr>
            <th>Signal</th>
            <th>Width</th>
            <th>Value</th>
          </tr>
        </thead>
        <tbody>
          ${this.rows.map((row: Unsafe) => html`
            <tr>
              <td>${row.name}</td>
              <td>${row.width}</td>
              <td>${row.renderedValue}</td>
            </tr>
          `)}
        </tbody>
      </table>
    `;
  }
}

const signalListStyle = css`
  :host { display: block; min-width: 0; }
  ul { list-style: none; margin: 0; padding: 0; }
  li {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding: 5px 0 5px 8px;
    border-bottom: 1px solid var(--line);
    font: 450 12px/1.5 var(--mono, monospace);
  }
  .name { min-width: 0; overflow-wrap: anywhere; }
  button {
    background: transparent;
    border: 1px solid transparent;
    border-radius: 5px;
    color: var(--muted);
    font-size: 17px;
    cursor: pointer;
    line-height: 1;
    width: 28px;
    height: 28px;
    padding: 0;
    flex: none;
  }
  button:hover { background: var(--bg-2); color: var(--danger); }
  button:focus-visible { outline: 2px solid var(--focus); }
`;

class RhdlWatchList extends LitElement {
  [key: string]: Unsafe;
  static properties = {
    names: { state: true }
  };

  static styles = signalListStyle;

  constructor() {
    super();
    this.names = [];
  }

  setNames(names: Unsafe) {
    this.names = Array.isArray(names) ? names.slice() : [];
  }

  onRemove(name: Unsafe) {
    this.dispatchEvent(new CustomEvent('watch-remove', {
      detail: { name },
      bubbles: true,
      composed: true
    }));
  }

  render() {
    return html`
      <ul class="pill-list">
        ${this.names.map((name: Unsafe) => html`
          <li>
            <span class="name">${name}</span>
            <button type="button" title="remove" aria-label=${`Remove watch ${name}`} @click=${() => this.onRemove(name)}>×</button>
          </li>
        `)}
      </ul>
    `;
  }
}

class RhdlBreakpointList extends LitElement {
  [key: string]: Unsafe;
  static properties = {
    rows: { state: true }
  };

  static styles = signalListStyle;

  constructor() {
    super();
    this.rows = [];
  }

  setBreakpoints(breakpoints: Unsafe, formatValue: Unsafe) {
    const formatter = typeof formatValue === 'function' ? formatValue : (value: Unsafe) => String(value ?? '');
    this.rows = (breakpoints || []).map((bp: Unsafe) => ({
      name: bp.name,
      label: `${bp.name}=${formatter(bp.value, bp.width)}`
    }));
  }

  onRemove(name: Unsafe) {
    this.dispatchEvent(new CustomEvent('breakpoint-remove', {
      detail: { name },
      bubbles: true,
      composed: true
    }));
  }

  render() {
    return html`
      <ul class="pill-list">
        ${this.rows.map((row: Unsafe) => html`
          <li>
            <span class="name">${row.label}</span>
            <button type="button" title="remove" aria-label=${`Remove breakpoint ${row.name}`} @click=${() => this.onRemove(row.name)}>×</button>
          </li>
        `)}
      </ul>
    `;
  }
}

if (!customElements.get('rhdl-watch-table')) {
  customElements.define('rhdl-watch-table', RhdlWatchTable);
}
if (!customElements.get('rhdl-watch-list')) {
  customElements.define('rhdl-watch-list', RhdlWatchList);
}
if (!customElements.get('rhdl-breakpoint-list')) {
  customElements.define('rhdl-breakpoint-list', RhdlBreakpointList);
}

export function renderWatchTableRows(dom: Unsafe, rows: Unsafe, formatValue: Unsafe) {
  const element = dom?.watchTableBody;
  if (!element) {
    return;
  }
  if (typeof element.setRows === 'function') {
    element.setRows(rows, formatValue);
  }
}

export function renderWatchListItems(dom: Unsafe, names: Unsafe) {
  const element = dom?.watchList;
  if (!element) {
    return;
  }
  if (typeof element.setNames === 'function') {
    element.setNames(names);
  }
}

export function renderBreakpointListItems(dom: Unsafe, breakpoints: Unsafe, formatValue: Unsafe) {
  const element = dom?.bpList;
  if (!element) {
    return;
  }
  if (typeof element.setBreakpoints === 'function') {
    element.setBreakpoints(breakpoints, formatValue);
  }
}
