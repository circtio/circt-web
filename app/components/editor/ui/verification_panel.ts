import { renderTiming } from '@circt/visualizer';

const style = `
.editor-verification {
  grid-column: 1 / -1;
  min-width: 0;
  container-type: inline-size;
}
.editor-verification[hidden], .editor-verification [hidden] { display: none !important; }
.editor-verification .verification-header, .editor-verification .verification-detail {
  display: flex;
  align-items: baseline;
  flex-wrap: wrap;
  gap: 4px 12px;
}
.editor-verification [data-summary] {
  margin-left: auto;
  color: var(--muted);
  font: 550 13px/1.5 var(--mono);
}
.editor-verification[data-state="passed"] [data-summary],
.editor-verification [data-result="pass"] { color: var(--live); }
.editor-verification:is([data-state="error"],[data-state="failed"]) [data-summary],
.editor-verification [data-result="fail"] { color: var(--danger); }
.editor-verification [data-message] {
  margin: 10px 0 0;
  font: 13px/1.5 var(--ui);
  overflow-wrap: anywhere;
  white-space: pre-wrap;
  color: var(--muted);
}
.editor-verification .verification-grid {
  display: grid;
  grid-template-columns: minmax(338px, 5fr) minmax(0, 6fr);
  gap: 10px 18px;
  margin-top: 10px;
}
.editor-verification table {
  width: 100%;
  border-spacing: 0;
  font: 500 13px/1.4 var(--mono);
  font-variant-numeric: tabular-nums;
}
.editor-verification :is(td, th) {
  padding: 1px 4px;
  border-bottom: 1px solid var(--line);
  text-align: center;
  white-space: nowrap;
}
.editor-verification thead :is(th:nth-child(2), th:nth-child(3)) { width: 8%; }
.editor-verification thead th {
  padding-block: 6px;
  color: var(--muted);
  font-weight: 500;
  font-size: 12px;
}
.editor-verification tbody tr { cursor: pointer; }
.editor-verification tbody tr:hover { background: var(--bg-2); }
.editor-verification tbody tr[data-selected] {
  box-shadow: inset 3px 0 var(--accent);
  background: var(--accent-bg);
}
.editor-verification tbody button {
  padding: 0;
  width: 32px;
  height: 34px;
  font: inherit;
  background: transparent;
  color: var(--muted);
  border: 0;
}
.editor-verification tbody button[aria-pressed=true] { color: var(--accent); }
.editor-verification tbody button:focus-visible { outline-offset: -2px; }
.editor-verification td[data-mismatch] {
  color: var(--danger);
  font-weight: 700;
  text-decoration: underline;
  text-underline-offset: 3px;
}
.editor-verification [data-waveform] {
  min-width: 0;
  background: var(--bg-0);
  color: var(--muted);
  border: 1px solid var(--line);
  border-radius: 7px;
  padding-inline: 6px;
  align-self: center;
  --trace-color: var(--accent);
  --trace-cursor: var(--accent);
}
.editor-verification svg { display: block; font-family: var(--mono); }
.editor-verification [data-lane] { color: var(--text); }
.editor-verification :is([data-signal=sum],[data-signal=carry]) { --trace-color: var(--live); }
.editor-verification [data-sample] { cursor: pointer; }
.editor-verification [data-sample]:hover { fill: var(--accent); fill-opacity: .12; }
.editor-verification [data-sample][data-mismatch] {
  fill: var(--danger);
  fill-opacity: .12;
  stroke: var(--danger);
  stroke-width: 1.5;
}
.editor-verification .verification-detail {
  margin: 9px 0 0;
  font: 12px/1.5 var(--mono);
  color: var(--muted);
}
.editor-verification .verification-detail strong { color: var(--text); font-weight: 550; }
@container (max-width: 680px) {
  .editor-verification .verification-grid { grid-template-columns: minmax(0, 1fr); }
  .editor-verification tbody button { height: 38px; }
}
@container (max-width: 370px) {
  .editor-verification table, .editor-verification thead th { font-size: 11px; }
  .editor-verification :is(td, th) { padding-inline: 1px; }
  .editor-verification tbody button { width: 26px; }
}
`;

const signals = ['a', 'b', 'sum', 'carry'] as const;

function check([a, b, sum, carry]: readonly number[]) {
  const expected = a + b;
  const actual = 2 * carry + sum;
  const errors = new Map<string, number>();
  if (sum !== (expected & 1)) errors.set('sum', expected & 1);
  if (carry !== (expected >> 1)) errors.set('carry', expected >> 1);
  return { values: [a, b, sum, carry], actual, expected, errors };
}

/** Render the vectors observed in Ruby execution order. Each column is
 * one test case. There is no clock or inferred propagation delay. */
export function createVerificationPanel(host: HTMLElement) {
  const doc = host.ownerDocument;
  if (!doc.querySelector('style[data-verification-panel]')) {
    const sheet = doc.createElement('style');
    sheet.dataset.verificationPanel = '';
    sheet.textContent = style;
    doc.head.append(sheet);
  }
  host.classList.add('editor-verification');
  host.innerHTML = `
    <div class="verification-header">
      <h2>Half-adder verification</h2>
      <span data-summary role="status"></span>
    </div>
    <p data-message aria-live="polite"></p>
    <div class="verification-grid" hidden>
      <table aria-label="Measured outputs and expected sum for each test vector">
        <thead><tr>
          <th scope="col">#</th><th scope="col">a</th><th scope="col">b</th>
          <th scope="col">sum</th><th scope="col">carry</th>
          <th scope="col" title="2 × carry + sum">Actual</th><th scope="col">a + b</th><th scope="col">Result</th>
        </tr></thead>
        <tbody></tbody>
      </table>
      <div data-waveform></div>
    </div>
    <div class="verification-detail" hidden>
      <strong data-current></strong>
      <span data-equation></span>
      <span data-expectation></span>
    </div>`;
  const get = (selector: string) => host.querySelector<HTMLElement>(selector)!;
  const summary = get('[data-summary]');
  const message = get('[data-message]');
  const grid = get('.verification-grid');
  const detail = get('.verification-detail');
  const body = get('tbody');
  const wave = get('[data-waveform]');
  let vectors: ReturnType<typeof check>[] = [];
  let cursor = 0;

  function reset(state: string, status: string, description: string) {
    host.dataset.state = state;
    vectors = [];
    body.replaceChildren();
    wave.replaceChildren();
    detail.hidden = grid.hidden = true;
    for (const part of detail.children) part.textContent = '';
    message.hidden = false;
    message.textContent = description;
    summary.textContent = status;
  }
  const clear = () => reset('empty', 'No results', 'Run the Ruby tests to compare sum and carry for each input pair.');
  const pending = () => reset('pending', 'Running…', 'Waiting for measured outputs from Ruby.');
  const fail = (reason: string) => reset('error', 'Run failed', reason || 'Ruby returned no test results.');

  function draw() {
    if (!vectors.length) return;
    wave.innerHTML = renderTiming({
      title: 'Measured levels by test vector',
      width: Math.max(240, wave.clientWidth - 12),
      start: 1,
      cursor,
      labelWidth: 60,
      interactive: true,
      lanes: signals.map((name, i) => ({ name, samples: vectors.map(row => row.values[i]) }))
    });
    for (const [i, row] of vectors.entries()) {
      for (const [name, expected] of row.errors) {
        const sample = wave.querySelector(`[data-signal="${name}"] [data-sample="${i}"]`)!;
        sample.setAttribute('data-mismatch', '');
        sample.querySelector('title')!.textContent += ' · expected ' + expected;
      }
    }
  }

  function select(index: number, focus = false) {
    const row = vectors[index];
    if (!row) return;
    cursor = index;
    for (const [i, tr] of Array.from(body.children).entries()) {
      const button = tr.querySelector('button')!;
      const selected = i === index;
      tr.toggleAttribute('data-selected', selected);
      button.setAttribute('aria-pressed', String(selected));
      button.tabIndex = selected ? 0 : -1;
      if (focus && selected) button.focus();
    }
    get('[data-current]').textContent = 'Vector ' + (index + 1);
    get('[data-equation]').textContent = '2 × carry + sum = ' + row.actual;
    const expected = get('[data-expectation]');
    expected.dataset.result = row.errors.size ? 'fail' : 'pass';
    expected.textContent = row.errors.size
      ? 'Expected ' + Array.from(row.errors, ([name, bit]) => name + ' = ' + bit).join(', ')
      : 'Expected ' + row.expected;
    draw();
  }

  function show(rows: readonly (readonly number[])[]) {
    if (!Array.isArray(rows) || !rows.length) return fail('Ruby returned no test vectors.');
    if (rows.some(row => !Array.isArray(row) || row.length !== 4 || !row.every(Number.isSafeInteger) ||
      ![0, 1].includes(row[0]) || ![0, 1].includes(row[1]))) {
      return fail('Each test needs two binary inputs and integer outputs for sum and carry.');
    }
    vectors = rows.map(check);
    const coverage = new Set(vectors.map(({ values: [a, b] }) => 2 * a + b)).size;
    const passed = vectors.filter(row => !row.errors.size).length;
    host.dataset.state = passed === vectors.length && coverage === 4 ? 'passed' : 'failed';
    summary.textContent = `${passed} of ${vectors.length} passed`;
    message.hidden = coverage === 4;
    message.textContent = message.hidden ? '' : `Tested ${coverage} of 4 input pairs. Include all four combinations to verify the half adder.`;
    body.innerHTML = vectors.map(({ values, actual, expected, errors }, i) => {
      const result = errors.size ? 'Fail' : 'Pass';
      const label = `Vector ${i + 1}, a ${values[0]}, b ${values[1]}, sum ${values[2]}, carry ${values[3]}, expected ${expected}, ${result}`;
      const cells = values.map((value, j) => {
        const bit = errors.get(signals[j]);
        return bit === undefined ? `<td>${value}</td>` : `<td data-mismatch title="Expected ${bit}">${value}</td>`;
      });
      return `<tr data-vector="${i}">
        <th scope="row"><button type="button" aria-label="${label}" title="Select vector ${i + 1}">${i + 1}</button></th>
        ${cells.join('')}<td>${actual}</td><td>${expected}</td>
        <td data-result="${errors.size ? 'fail' : 'pass'}">${result}</td></tr>`;
    }).join('');
    detail.hidden = grid.hidden = false;
    const failure = vectors.findIndex(row => row.errors.size);
    select(failure >= 0 ? failure : vectors.length - 1);
  }

  body.addEventListener('click', event => {
    const row = (event.target as Element).closest<HTMLElement>('[data-vector]');
    if (row) select(Number(row.dataset.vector));
  });
  body.addEventListener('keydown', event => {
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    let next = cursor;
    switch (event.key) {
      case 'ArrowUp': case 'ArrowLeft': next--; break;
      case 'ArrowDown': case 'ArrowRight': next++; break;
      case 'Home': next = 0; break;
      case 'End': next = vectors.length - 1; break;
      default: return;
    }
    event.preventDefault();
    event.stopPropagation();
    select(Math.max(0, Math.min(next, vectors.length - 1)), true);
  });
  wave.addEventListener('click', event => {
    const sample = (event.target as Element).closest('[data-sample]');
    if (sample) select(Number(sample.getAttribute('data-sample')));
  });
  if (typeof ResizeObserver === 'function') new ResizeObserver(draw).observe(wave);
  clear();
  return { clear, pending, show, fail };
}
