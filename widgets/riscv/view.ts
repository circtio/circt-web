import { html, type TemplateResult } from 'lit-html';
import type { Command, Sample } from '../protocol';

const hex = (n: number, digits = 8) => n.toString(16).padStart(digits, '0');
const offset = (pc: number) => '+' + hex(pc & 255, 2);

export function riscvView({ pins: p, ticks, text }: Sample, send: (command: Command) => void): TemplateResult {
  const control = (name: string, value: number) => send({ type: 'control', name, value });
  const operand = (name: 'lhs' | 'rhs', reg: string) => html`
    <label>${reg}
      <input type="number" min="-2048" max="2047" step="1" aria-label=${'Immediate for ' + reg}
        .value=${String(p[name])}
        @keydown=${(e: KeyboardEvent) => {
          if (e.key === 'Enter') (e.currentTarget as HTMLInputElement).blur();
        }}
        @change=${(e: Event) => {
          const el = e.currentTarget as HTMLInputElement;
          const value = Number.isFinite(el.valueAsNumber)
            ? Math.min(2047, Math.max(-2048, Math.trunc(el.valueAsNumber))) : p[name];
          el.value = String(value);
          if (p[name] !== value) control(name, value);
        }}>
    </label>`;
  const instructions = [
    ['addi', 'x10, x0, ' + p.lhs],
    ['addi', 'x11, x0, ' + p.rhs],
    ['addi', 'x1, x0, 89', 'Y'],
    [p.bit13 ? 'bltu' : 'blt', 'x10, x11, +8'],
    ['addi', 'x1, x0, 78', 'N'],
    ['lui', 'x2, 0x10000'],
    ['sb', 'x1, 0(x2)'],
    ['jal', 'x0, 0']
  ];
  const interpret = (bits: number) => (p.bit13 ? bits : bits | 0).toLocaleString('en-US');
  const atBranch = p.branchSeen && ticks === 3;
  const detail = p.data_we ? 'Store 0x' + hex(p.data_wdata & 255, 2) + ' at 0x' + hex(p.data_addr)
    : p.halted ? 'Self-loop at ' + offset(p.debug_pc)
    : 'Next PC ' + offset(p.pc_next);
  const registers = [
    ['x10', 'debug_x10'], ['x11', 'debug_x11'], ['x1', 'debug_x1'], ['x2', 'debug_x2']
  ];
  return html`<div class="rv-lab">
    <div class="rv-settings">
      <div class="rv-operands">
        ${operand('lhs', 'x10')} <span aria-hidden="true">&lt;</span> ${operand('rhs', 'x11')}
      </div>
      <div class="rv-mode" role="group" aria-label="Branch comparison">
        ${['Signed', 'Unsigned'].map((name, i) => html`
          <button type="button" aria-pressed=${String(p.bit13 === i)}
            @click=${() => control('bit13', i)}>${name}</button>`)}
      </div>
    </div>
    <div class="rv-decision" data-sampled=${String(!!p.branchSeen)}>
      <span>${p.branchSeen ? interpret(p.debug_x10) + ' < ' + interpret(p.debug_x11) + ' ?' : 'Loading registers…'}</span>
      <b>${p.branchSeen ? (p.taken ? 'Taken' : 'Fall through') + ' → ' + offset(p.afterBranch) : 'Branch at +0c'}</b>
    </div>
    <div class="rv-grid">
      <div class="rv-code">
        <div class="rv-caption">Program <span>0x80000000 + offset</span></div>
        <ol aria-label="Assembly listing with hexadecimal offsets">
          ${instructions.map(([op, args, letter], i) => html`
            <li aria-current=${(p.debug_pc & 255) === i * 4 ? 'step' : 'false'}
              ?data-skip=${i === 4 && p.taken === 1}>
              <span>+${hex(i * 4, 2)}</span><strong>${op}</strong><span>${args}</span>
              ${letter ? html`<small>'${letter}'</small>` : null}
            </li>`)}
        </ol>
        ${p.branchSeen ? html`<svg class="rv-route" viewBox="0 0 28 84" aria-hidden="true"
          data-active=${String(!!atBranch)}>
          <path d=${'M2 14 H15 Q23 14 23 22 V' + (p.taken ? 62 : 34)
            + ' q0 8 -8 8 H3 m5 -5 -5 5 5 5'} />
        </svg>` : null}
      </div>
      <div class="rv-state">
        <div class="rv-caption">Registers <span>hex</span></div>
        <dl>
          ${registers.map(([name, key]) => html`<div>
            <dt>${name}</dt><dd data-register=${name}>${hex(p[key])}</dd>
          </div>`)}
        </dl>
        <div class="rv-serial" data-filled=${String(!!text)}>
          <span>UART TX<small>${text ? '0x' + hex(p.uartByte, 2) : 'Waiting'}</small></span>
          <output data-pin="uart" aria-label="Serial output">${text || '–'}</output>
        </div>
      </div>
    </div>
    <div class="rv-details">
      <span>PC <b data-pin="pc">${hex(p.debug_pc)}</b></span>
      <span>${detail}</span>
    </div>
    <label class="rv-clock">Clock edge
      <input type="range" min="0" max=${p.taken ? 6 : 7} step="1" .value=${String(ticks)}
        aria-label="Replay through clock edge" @input=${(event: Event) =>
          control('seek', (event.currentTarget as HTMLInputElement).valueAsNumber)}>
      <output>${ticks}</output>
    </label>
  </div>`;
}
