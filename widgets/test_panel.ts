import { html, nothing } from 'lit-html';
import type { CheckResult } from './checks';

export class TestPanel {
  private results: CheckResult[] = [];
  private passed = 0;
  private running = false;
  private error = '';

  constructor(private paint: () => void, private run: () => void) {}

  get ready() { return this.results.length > 0; }

  clear() {
    this.running = false;
    this.results = [];
    this.error = '';
  }

  open() {
    if (!this.running && !this.ready && !this.error) this.run();
  }

  csv(unit: string) {
    const lines = [['case', unit, 'signal', 'expected', 'actual', 'passed'].join(',')];
    for (const { label, signal, ticks, expected, actual } of this.results) {
      lines.push(['"' + label.replaceAll('"', '""') + '"', ticks, signal, expected, actual, expected === actual].join(','));
    }
    return lines.join('\r\n') + '\r\n';
  }

  start() {
    this.running = true;
    this.error = '';
    this.results = [];
    this.paint();
  }

  failed(message: string) {
    this.error = message;
    this.running = false;
    this.paint();
  }

  complete(results: CheckResult[], passed: number) {
    this.results = results;
    this.passed = passed;
    this.running = false;
    this.paint();
  }

  view(unit: string, format: (name: string, value: number) => string) {
    const { running, results, passed, error } = this;
    const status = running ? 'running' : error ? 'error' : !results.length ? 'idle' :
      passed === results.length ? 'passed' : 'failed';
    // Keep failures at the top. Preserve the vector order inside each group.
    const ordered = [...results].sort((a, b) => Number(a.expected === a.actual) - Number(b.expected === b.actual));
    return html`<div class="test-panel" data-suite=${status}>
      <div class="test-actions">
        <div>
          <strong role="status">${running ? 'Running tests…' : error || (results.length ?
            passed + ' of ' + results.length + ' checks passed' : 'Regression tests')}</strong>
          <p>These checks use a separate instance. Running them preserves the live model and its trace.</p>
        </div>
        <button ?disabled=${running} @click=${this.run}>Run tests</button>
      </div>
      ${ordered.length ? html`<div class="trace-scroll" role="region" aria-label="Test results" tabindex="0">
        <table><thead><tr><th scope="col">Test case</th><th scope="col">Expected</th><th scope="col">Actual</th></tr></thead>
          <tbody>${ordered.map(({ label, signal, actual, expected, ticks }) => html`
            <tr data-case=${actual === expected ? 'pass' : 'fail'}>
              <th scope="row">${label}<small>${signal} · ${unit} ${ticks}</small></th>
              <td data-label="Expected">${format(signal, expected)}</td>
              <td data-label="Actual">${format(signal, actual)} <b>${actual === expected ? 'PASS' : 'FAIL'}</b></td>
            </tr>`)}
          </tbody>
        </table></div>` : nothing}
    </div>`;
  }
}
