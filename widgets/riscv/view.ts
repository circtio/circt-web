import { probe } from '../probe';
import { html, type TemplateResult } from 'lit-html';
import type { Command, Sample } from '../protocol';

const hex = (n: number, digits = 8) => n.toString(16).padStart(digits, '0');
const offset = (pc: number) => '+' + hex(pc & 255, 2);
type Control = (name: string, value: number) => void;

function clock(ticks: number, last: number, control: Control) {
  return html`<label class="rv-clock">Clock edge
    <input type="range" min="0" max=${last} step="1" .value=${String(ticks)}
      aria-label="Replay through clock edge" @input=${(event: Event) =>
        control('seek', (event.currentTarget as HTMLInputElement).valueAsNumber)}>
    <output>${ticks}</output>
  </label>`;
}

function serial(p: Sample['pins'], text?: string) {
  return html`<div class="rv-serial" data-filled=${String(!!text)}>
    <span>UART TX<small>${text ? '0x' + hex(p.uartByte, 2) : p.faulted ? 'No byte' : 'Waiting'}</small></span>
    <output data-pin="uart" aria-label="Serial output">${text || '–'}</output>
  </div>`;
}

function storeView(p: Sample['pins'], ticks: number, text: string | undefined, control: Control, inspect: boolean) {
  const store = p.data_we || p.data_page_fault;
  const mode = p.priv_mode === 3 ? 'Machine' : 'Supervisor';
  const status = p.faulted ? 'Reached trap vector' : p.data_page_fault ? 'Store page fault · ' + p.trap_cause
    : p.data_we ? 'Store 0x' + hex(p.data_wdata & 255, 2) : text ? 'Byte received' : 'Setting up store';
  const address = (value: number) => store ? '0x' + hex(value) : '–';
  return html`<div class="rv-lab">
    <div class="rv-mode rv-map" role="group" aria-label="Replay a store with page permissions">
      ${['Bare', 'Writable', 'Read only'].map((label, i) => html`
        <button type="button" aria-pressed=${String(i === p.mapping)}
          @click=${() => control('mapping', i)}>${label}</button>`)}
    </div>
    <div class="rv-decision">
      <span data-rv="mode">${mode} · ${p.satp_translate ? 'Sv32' : 'Bare'}</span>
      <b data-rv="status">${status}</b>
    </div>
    <dl class="rv-walk">
      <div><dt>Virtual address</dt><dd data-rv="virtual">${address(p.data_vaddr)}</dd></div>
      ${p.mapping ? [1, 0].map(i => html`
        <div><dt>Level ${i} entry</dt><dd>${store ? address(p['data_ptw_addr' + i]) + ' → ' : ''}
          ${probe('data_ptw_pte' + i, html`<b data-rv=${'pte' + i}>${address(p['data_ptw_pte' + i])}</b>`, inspect)}</dd></div>`) : null}
      <div><dt>Bus address</dt><dd>${probe('data_addr', html`<span data-rv="physical">${address(p.data_addr)}</span>`, inspect)}</dd></div>
      <div><dt>Write enable</dt><dd>${probe('data_we', html`<span data-pin="data_we">${p.data_we}</span>`, inspect)}</dd></div>
    </dl>
    ${serial(p, text)}
    <div class="rv-details">
      <span>PC ${probe('debug_pc', html`<b data-pin="pc">0x${hex(p.debug_pc)}</b>`, inspect)}</span>
      <span>Instruction <b>0x${hex(p.debug_inst)}</b></span>
    </div>
    ${clock(ticks, p.mapping ? 13 : p.taken ? 6 : 7, control)}
  </div>`;
}

function writeback(p: Sample['pins']) {
  const output = p.data_we ? 'Write byte → 0x' + hex(p.data_addr)
    : !p.reg_write_final ? 'Register writes disabled'
    : p.rd === 0 ? 'Discard write to x0'
    : 'x' + p.rd + ' ← 0x' + hex(p.rd_data);
  return html`<div class="rv-writeback">
    <span>Next edge</span>
    <b data-rv="writeback">${output}</b>
  </div>`;
}

export function riscvView({ pins: p, ticks, text }: Sample, send: (command: Command) => void, inspect = false): TemplateResult {
  const control = (name: string, value: number) => send({ type: 'control', name, value });
  if (p.mapping !== undefined) return storeView(p, ticks, text, control, inspect);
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
            <dt>${name}</dt><dd>${probe(key, html`<span data-register=${name}>${hex(p[key])}</span>`, inspect)}</dd>
          </div>`)}
        </dl>
        ${serial(p, text)}
      </div>
    </div>
    <div class="rv-details">
      <span>PC ${probe('debug_pc', html`<b data-pin="pc">${hex(p.debug_pc)}</b>`, inspect)}</span>
      <span>${detail}</span>
    </div>
    ${inspect ? writeback(p) : null}
    ${clock(ticks, p.taken ? 6 : 7, control)}
  </div>`;
}
