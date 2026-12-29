import { probe } from '../probe';
import { html, nothing } from 'lit-html';
import type { Command, Sample } from '../protocol';
import { cpuView as addition, hex } from '../clocked';
import { base, cell, columns, displays, rows } from './display';

type Send = (command: Command) => void;

function display({ pins: p }: Sample, send: Send) {
  const row = Math.floor((p.target - base) / columns), column = (p.target - base) % columns;
  const target = hex(p.target, 4);
  const glyph = String.fromCharCode(p.display);
  const x = 4 + column * 8, y = 5 + row * 10;
  const right = x > 320;
  const move = (e: Event, vertical: boolean) => {
    const input = e.currentTarget as HTMLInputElement;
    const initial = vertical ? row : column;
    if (!input.value || !input.validity.valid) input.value = String(initial);
    const value = input.valueAsNumber;
    if (value !== initial) {
      const offset = vertical ? cell(value, column) : cell(row, value);
      send({ type: 'control', name: 'cell', value: offset });
    }
  };
  const coordinate = (label: string, value: number, count: number, vertical: boolean) => html`
    <label>${label}
      <input type="number" inputmode="numeric" min="0" max=${count - 1} .value=${String(value)}
        @change=${(e: Event) => move(e, vertical)}
        @keydown=${(e: KeyboardEvent) => {
          if (e.key === 'Enter') (e.currentTarget as HTMLInputElement).blur();
        }}>
    </label>`;
  return html`<div class="cpu-body">
    <div class="choices" role="group" aria-label="CPU8 display program">
      ${displays.map((item, i) => html`
        <button type="button" aria-pressed=${String(p.program === i + 1 && row === item.row && column === item.column)}
          @click=${() => send({ type: 'control', name: 'program', value: i + 1 })}>
          ${item.glyph} at (${item.row}, ${item.column})
        </button>`)}
    </div>
    <div class="cpu-screen">
      <svg viewBox="-8 -10 656 260" role="img"
        aria-label=${'80 by 24 text memory. Row ' + row + ', column ' + column + (p.display ? ' has ' + glyph : ' is empty.')}>
        <defs><pattern id="cpu-cell" width="8" height="10" patternUnits="userSpaceOnUse">
          <circle cx="4" cy="5" r="1.2" fill="#52617c"/>
        </pattern></defs>
        <rect width="640" height="240" fill="url(#cpu-cell)"/>
        <path d=${'M0 ' + y + 'H640 M' + x + ' 0V240'} stroke="#d7def959" />
        <circle cx=${x} cy=${y} r="6" fill=${p.display ? '#a4ffbf' : '#101932'} stroke="#a4ffbf"/>
        <path d=${'M' + (x + (right ? -6 : 6)) + ' ' + y + ' L' + (right ? 280 : 360) + ' 120'}
          fill="none" stroke="#a4ffbf" stroke-width="1.5" />
        <g transform=${right ? 'translate(-300)' : 'translate(0)'}>
          <rect x="360" y="60" width="220" height="120" rx="8" fill="#162440" stroke="#6e7e99" />
          <text x="396" y="136" text-anchor="middle" fill="#a4ffbf" font-size="54">${p.display ? glyph : '·'}</text>
          <text x="441" y="109" fill="#fff" font-size="24">${target}</text>
          <text x="441" y="142" fill="#a4ffbf" font-size="23">${hex(p.display)}</text>
        </g>
      </svg>
    </div>
    <div class="cpu-cell">
      ${coordinate('Row', row, rows, true)}
      ${coordinate('Column', column, columns, false)}
    </div>
    <dl class="cpu-probes" aria-label="Accumulator and RAM">
      ${[['PC', p.pc_out], ['ACC', p.acc_out], ['$0E', p.temp], ['$0F', p.result], [target, p.display]].map(
        ([label, value]) => html`<div><dt>${label}</dt><dd data-register=${label}>${hex(Number(value))}</dd></div>`)}
    </dl>
  </div>`;
}

export function cpuView(sample: Sample, send: Send, inspect = false) {
  const { ticks, pins: p } = sample;
  const body = p.program ? display(sample, send) : addition(sample, (lhs, rhs) => send({ type: 'reset', lhs, rhs }), inspect);
  if (!inspect) return body;

  const control = (name: string, value: number) => send({ type: 'control', name, value });
  const last = p.program ? 28 : 21;
  return html`${body}
    <div class="cpu-clocks">
      ${p.program ? nothing : html`<dl class="cpu-probes" aria-label="ALU pins">
        ${[['A', 'alu__a'], ['B', 'alu__b'], ['Result', 'alu__result'], ['Carry', 'alu__cout'], ['Overflow', 'alu__overflow']].map(
          ([label, pin], i) => html`<div><dt>${label}</dt><dd>${probe(pin,
            html`<span data-pin=${pin}>${i < 3 ? hex(p[pin]) : p[pin]}</span>`, inspect)}</dd></div>`)}
      </dl>`}
      <div class="cpu-clock-controls">
        <button type="button" @click=${() => control('cycle', 1)} ?disabled=${!!p.halted}>One clock</button>
        <label class="range">
          <input type="range" min="0" max=${last} .value=${String(ticks)} aria-label="Replay to CPU8 clock"
            @input=${(e: Event) => control('seek', (e.currentTarget as HTMLInputElement).valueAsNumber)}>
          ${ticks} / ${last}
        </label>
      </div>
    </div>`;
}
