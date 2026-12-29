import { LitElement, html } from 'lit';
import { signalTableStyle } from '../../../core/lib/signal_table_style';
import { setDomProperty } from '../../../core/lib/dom_updates';

class RhdlApple2Debug extends LitElement {
  [key: string]: unknown;
  declare rows: Array<[string, string]>;
  declare enabled: boolean;
  static properties = {
    rows: { state: true },
    enabled: { state: true }
  };

  static styles = signalTableStyle;

  constructor() {
    super();
    this.rows = [];
    this.enabled = false;
  }

  setData(rows: unknown, enabled: unknown) {
    this.rows = Array.isArray(rows)
      ? rows.map((row) => {
          const pair = Array.isArray(row) ? row : [];
          const name = String(pair[0] ?? '-');
          const value = String(pair[1] ?? '');
          return [name, value] as [string, string];
        })
      : [];
    this.enabled = !!enabled;
  }

  render() {
    if (!this.enabled) {
      return html`<div class="empty">Apple II runner inactive</div>`;
    }
    return html`
      <table class="runner-debug-table">
        <thead>
          <tr>
            <th>Signal</th>
            <th>Value</th>
          </tr>
        </thead>
        <tbody>
          ${this.rows.map(([name, value]) => html`
            <tr>
              <td>${name}</td>
              <td>${value}</td>
            </tr>
          `)}
        </tbody>
      </table>
    `;
  }
}

if (!customElements.get('rhdl-apple2-debug')) {
  customElements.define('rhdl-apple2-debug', RhdlApple2Debug);
}

export function renderApple2DebugRows(dom: Unsafe, rows: unknown, speakerText: unknown, apple2Enabled: unknown) {
  const element = dom?.apple2DebugBody;
  if (element && typeof element.setData === 'function') {
    element.setData(rows, apple2Enabled);
  }

  const label = apple2Enabled ? String(speakerText || 'Speaker toggles: -') : 'Speaker toggles: -';
  setDomProperty(dom?.apple2SpeakerToggles, 'textContent', label);
}
