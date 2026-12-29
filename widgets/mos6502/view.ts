import { probe } from '../probe';
import { html, svg, nothing, type TemplateResult } from 'lit-html';
import type { Command, Sample } from '../protocol';
import { hex } from '../clocked';

const cells = [0x1200, 0x12fe, 0x12ff, 0x1300];
const phases = ['Ready', 'Opcode', 'Decode', 'Pointer low', 'Pointer high', 'Target low', 'Target high', 'Execute'];
const digits = (byte: number) => hex(byte).slice(1);

export function mos6502View({ pins, ticks }: Sample, send: (command: Command) => void, inspect = false): TemplateResult {
  const control = (name: string, value: number) => send({ type: 'control', name, value });
  const direct = pins.program === 1;
  const operand = hex(0x1200 + pins.pointer, 4);
  const last = direct ? 5 : 7;
  const phase = direct ? ['Ready', 'Opcode', 'Decode', 'Operand low', 'Operand high', 'Execute'][ticks] : phases[ticks];

  // Show only observed reads. A dotted line previews the address currently
  // on the bus, without predicting where the processor will fetch next.
  const source = (read: number) => ticks === read - 1 ? pins.nextAddr : pins['addr' + read];
  const low = source(5), high = source(6);

  function memory(address: number) {
    const name = 'm' + address.toString(16);
    const byte = pins[name];
    const save = (input: HTMLInputElement) => {
      const value = /^[0-9a-f]{1,2}$/i.test(input.value) ? parseInt(input.value, 16) : byte;
      input.value = digits(value);
      if (value !== byte) control(name, value);
    };
    const edit = (e: KeyboardEvent) => {
      const input = e.currentTarget as HTMLInputElement;
      if (e.key === 'Escape') input.value = digits(byte);
      if (e.key === 'Enter' || e.key === 'Escape') input.blur();
      if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
        e.preventDefault();
        input.value = digits((byte + (e.key === 'ArrowUp' ? 1 : -1)) & 255);
        save(input);
        input.select();
      }
    };
    return html`<label class="mos-cell" data-part=${address === low ? 'low' : address === high ? 'high' : ''}>
      ${hex(address, 4)}
      <span class="mos-byte"><span aria-hidden="true">$</span>
        <input type="text" maxlength="2" spellcheck="false" autocapitalize="characters" autocomplete="off"
          aria-label=${'Hex byte at ' + hex(address, 4)} data-control=${name} .value=${digits(byte)}
          @focus=${(e: FocusEvent) => (e.currentTarget as HTMLInputElement).select()}
          @keydown=${edit} @change=${(e: Event) => save(e.currentTarget as HTMLInputElement)}>
      </span>
    </label>`;
  }

  function wire(address: number, part: 'low' | 'high', pending: boolean) {
    const cell = cells.indexOf(address);
    if (cell < 0) return nothing;
    // One track per RAM cell. Each target byte takes 9.5% of the width.
    const x = 50 + 100 * cell;
    const end = part === 'high' ? 181 : 219;
    const path = `M${x} 0 V5 C${x} 30 ${end} 15 ${end} 42 V48`;
    return svg`<g data-part=${part}>
      <path class="mos-bridge" d=${path} />
      <path ?data-pending=${pending} d=${path} />
      <path d=${`M${end - 5} 43 l5 5 5 -5`} />
    </g>`;
  }

  return html`<div class="mos-lab">
    ${inspect ? html`<div class="mos-modes choices" role="group" aria-label="JMP addressing mode">
      ${['Indirect · $6C', 'Absolute · $4C'].map((name, i) => html`<button type="button"
        aria-pressed=${String(i === pins.program)} @click=${() => control('program', i)}>${name}</button>`)}
    </div>` : nothing}
    <div class="mos-head">
      <div class="mos-op">JMP ${direct ? operand : '(' + operand + ')'}
        <small>$8000 · ${direct ? '4C' : '6C'} ${digits(pins.pointer)} 12</small>
      </div>
      <div class="choices" role="group" aria-label=${direct ? 'Jump address' : 'Indirect pointer'}>
        ${[0xfe, 0xff].map(value => html`<button type="button" aria-pressed=${String(pins.pointer === value)}
          @click=${() => control('pointer', value)}>${hex(0x1200 + value, 4)}</button>`)}
      </div>
    </div>

    <div class="mos-map">
      ${direct ? html`<div class="mos-absolute">
        <div class="mos-note"><b>Instruction bytes</b> Direct target</div>
        <div class="mos-operands">
          ${['Opcode', 'Low', 'High'].map((label, i) => html`<span>${label}
            <strong>${ticks >= [1, 3, 4][i] ? hex(pins['data' + [1, 3, 4][i]]) : '··'}</strong>
            ${hex(0x8000 + i, 4)}
          </span>`)}
        </div>
      </div>` : html`<div class="mos-note"><b>RAM</b> Edit a byte in hex</div>
      <div class="mos-cells">${cells.map(memory)}</div>
      <svg class="mos-paths" viewBox="0 0 400 50" preserveAspectRatio="none" aria-hidden="true">
        ${wire(low, 'low', ticks === 4)}
        ${wire(high, 'high', ticks === 5)}
      </svg>`}
      <div class="mos-target">
        <span>High</span>
        <output aria-label="Jump target" data-pin="target"><span>$</span><b data-part="high">${ticks >= last - 1 ? digits(pins['data' + (last - 1)]) : '··'}</b><b data-part="low">${ticks >= last - 2 ? digits(pins['data' + (last - 2)]) : '··'}</b></output>
        <span>Low</span>
      </div>
    </div>

    ${inspect ? html`<div class="mos-detail">
      <span>Mode <b data-pin="mode">${ticks ? pins.mode : '—'}</b></span>
      <span>Load L/H <b data-pin="load">${ticks ? pins.loadLo + '/' + pins.loadHi : '—'}</b></span>
      <span>Operand ${probe('operand', html`<b data-pin="operand">${hex(pins.operand, 4)}</b>`, inspect)}</span>
    </div>` : nothing}
    <div class="mos-status" aria-live="polite" aria-atomic="true">
      <strong>${phase}</strong>
      <span>${ticks ? html`${probe('addr', html`<b data-pin="addr">${hex(pins.addr, 4)}</b>`, inspect)} → ${probe('data', html`<b data-pin="data">${hex(pins.data)}</b>`, inspect)}` : 'Before fetch'}</span>
      <span class="mos-pc" ?data-loaded=${!!pins.halted}>PC ${probe('pc', html`<b data-pin="pc">${hex(pins.pc, 4)}</b>`, inspect)}</span>
    </div>
    <label class="mos-seek">Read
      <input type="range" min="0" max=${last} step="1" .value=${String(ticks)}
        aria-label="Replay through bus read" aria-valuetext=${ticks + ' of ' + last + ', ' + phase}
        @input=${(e: Event) => control('seek', (e.currentTarget as HTMLInputElement).valueAsNumber)}>
      <output>${ticks} / ${last}</output>
    </label>
  </div>`;
}
