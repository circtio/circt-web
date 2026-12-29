import { probe } from './probe';
import { html } from 'lit-html';
import { unsafeHTML } from 'lit-html/directives/unsafe-html.js';
import { renderTiming } from '@circt/visualizer';
import type { Sample } from './protocol';

export const hex = (value: number, length = 2) => '$' + value.toString(16).toUpperCase().padStart(length, '0');

export function counterView(samples: Sample[], cursor: number, narrow: boolean, inspect: (index: number) => void, debuggerOpen = false) {
  const size = narrow ? 8 : 14;
  const selected = samples.findIndex(s => s.ticks === cursor);
  const end = selected < 0 ? samples.length : Math.min(samples.length, Math.max(size, selected + size));
  const visible = samples.slice(Math.max(0, end - size), end);
  const index = Math.max(0, cursor < 0 ? visible.length - 1 : visible.findIndex(s => s.ticks === cursor));
  const current = visible[index];
  const count = current.pins.count;
  if (debuggerOpen) return html`<div class="counter-body">
    <div class="count-line"><span>${cursor < 0 ? 'Live' : 'Selected'} clock edge</span><strong>${current.ticks}</strong></div>
    <div class="count-word">
      <div class="count-cells" aria-label="Counter bits, most significant first">
        ${[3,2,1,0].map(i => html`<div><span>Q${i}</span><b data-on=${count >> i & 1}>${count >> i & 1}</b></div>`)}
      </div>
      <div class="count-line">count[3:0]<output data-pin="count">${count}</output></div>
    </div>
  </div>`;
  const width = narrow ? 346 : 566;
  const lanes = [3, 2, 1, 0].map(bit => ({
    name: 'Q' + bit,
    samples: visible.map(s => (s.pins.count >> bit) & 1)
  }));
  const trace = renderTiming({
    title: 'Counter values after rising clock edges', width, lanes: [
      { name: 'Count', bus: true, samples: visible.map(s => String(s.pins.count)) },
      ...lanes
    ], start: visible[0].ticks, cursor: index
  });
  const pick = (element: HTMLInputElement) => inspect(visible[Number(element.value)].ticks);
  return html`<div class="counter-body">
    <div class="counter-readout">
      <div>Clock edge <b>${current.ticks}</b></div>
      <div class="bits" aria-label="Binary output">
        ${[3,2,1,0].map(i => html`<span data-on=${(count >> i) & 1}>${(count >> i) & 1}</span>`)}
        <span>=</span> <output data-pin="count">${count}</output>
      </div>
    </div>
    <div class="trace" style=${'--trace-left:' + 70 / width * 100 + '%'}>
      ${unsafeHTML(trace)}
      <div class="scrub">${visible.map((sample, i) => html`<button tabindex="-1" aria-hidden="true"
          ?data-current=${i === index} title=${'Edge ' + sample.ticks + ' = ' + sample.pins.count}
          @click=${() => inspect(sample.ticks)}></button>`)}</div>
    </div>
    <label class="range">Inspect
      <input type="range" min="0" max=${visible.length - 1} step="1"
        .value=${String(index)} @input=${(e: Event) => pick(e.target as HTMLInputElement)}
        aria-valuetext=${'Clock edge ' + current.ticks + ', count ' + count}>
    </label>
  </div>`;
}

export function cpuView({ pins, ticks }: Sample, load: (a: number, b: number) => void, inspect = false) {
  const { lhs, rhs, pc_out: pc, acc_out: acc, zero, halted, temp, result } = pins;
  const instructions = [
    [0x20, 'LDI', '#' + hex(lhs), 'Load ' + lhs],
    [0x22, 'STA', '$0E', 'Store operand'],
    [0x23, 'LDI', '#' + hex(rhs), 'Load ' + rhs],
    [0x25, 'ADD', '$0E', 'Add saved byte'],
    [0x26, 'STA', '$0F', 'Store result'],
    [0x27, 'HLT', '', 'Halt']
  ] as const;
  const input = (first: boolean) => html`<input type="number" inputmode="numeric" min="0" max="255"
    .value=${String(first ? lhs : rhs)} aria-label=${first ? 'First byte' : 'Second byte'}
    @change=${(e: Event) => {
      const target = e.currentTarget as HTMLInputElement;
      const value = Math.min(255, Math.max(0, Math.floor(target.valueAsNumber) || 0));
      target.value = String(value);
      load(first ? value : lhs, first ? rhs : value);
    }}>`;
  return html`<div class="cpu-body">
    <div class="program-inputs">
      <div>${input(true)} + ${input(false)} = <output data-pin="result">${halted || (pc === 39 && !pins.mem_write_en) ? result : '—'}</output></div>
      <div class="cycle">${ticks} cycle${ticks === 1 ? '' : 's'}</div>
    </div>
    <div class="processor">
      <ol aria-label="Assembly instructions">
        ${instructions.map(([address, op, operand, label]) => html`
          <li aria-current=${address === pc ? 'step' : 'false'}>
            <span>${hex(address)}</span><strong>${op}</strong><b>${operand}</b><small>${label}</small>
          </li>`)}
      </ol>
      <dl aria-label="Register and memory values">
        ${[['PC', hex(pc), 'pc_out'], ['ACC', hex(acc), 'acc_out'], ['Z', zero, 'zero'],
          ['$0E', hex(temp), ''], ['$0F', hex(result), '']].map(
          ([name, value, pin]) => html`<div><dt>${name}</dt><dd>${probe(String(pin),
            html`<span data-register=${name}>${value}</span>`, inspect)}</dd></div>`)}
      </dl>
    </div>
  </div>`;
}
