import { html, render } from 'lit';
import { decode32 } from '../riscv/lib/riscv_disasm';

interface PipelinePins {
  has_signal(name: string): boolean;
  peek(name: string): number;
}

const registers = 'zero ra sp gp tp t0 t1 t2 s0 s1 a0 a1 a2 a3 a4 a5 a6 a7 s2 s3 s4 s5 s6 s7 s8 s9 s10 s11 t3 t4 t5 t6'.split(' ');
const hex = (value: number) => value.toString(16).toUpperCase().padStart(8, '0');

function instruction(word: number | null, pc: number | null) {
  if (word == null || pc == null) return null;
  const text = decode32(word, pc);
  const op = text.includes(',') ? text.split(',')[0] : text.split(' ')[0];
  return op === '???' ? { op: 'Unknown', text: `Instruction 0x${hex(word)}` } : { op, text };
}

// The supplied UART guest uses .option norvc. MEM and WB latch the address
// after the instruction, always four bytes ahead for this fixed-width guest.
function previousPc(next: number | null) {
  return next == null ? null : (next - 4) >>> 0;
}

export function readPipeline(sim: PipelinePins | null) {
  const pin = (name: string) => {
    if (!sim?.has_signal(name)) return null;
    const value = sim.peek(name);
    return Number.isFinite(value) ? value >>> 0 : null;
  };
  const stall = pin('stall'), flushFetch = pin('flush_if_id'), flushDecode = pin('flush_id_ex');
  const fetch = pin('current_pc') ?? pin('debug_pc') ?? pin('inst_addr');
  const decode = pin('id_pc'), execute = pin('ex_pc');
  const memory = previousPc(pin('mem_pc_plus4')), writeback = previousPc(pin('wb_pc_plus4'));
  const bubble = pin('ex_is_bubble');
  const executeEmpty = bubble == null ? (pin('ex_opcode') ?? execute) === 0 : bubble === 1;
  const read = pin('data_re'), write = pin('data_we'), address = pin('data_addr');
  const access = read && write ? 'R/W' : write ? 'Write' : read ? 'Read'
    : read === 0 && write === 0 ? 'Pass' : null;
  const enabled = pin('wb_reg_write'), rd = pin('wb_rd_addr'), data = pin('wb_data');
  const destination = enabled && rd ? registers[rd] : null;
  const wb = destination ? {
    op: `→ ${destination}`,
    text: `${destination} (x${rd})${data == null ? '' : ` ← 0x${hex(data)}`}`
  } : enabled === 0 || rd === 0 ? { op: 'Pass', text: 'No register write' } : null;

  // This pipeline clears the opcode and PC on a bubble. WB has no opcode
  // or valid bit, and clears its saved next PC to 4 (the guest runs in RAM).
  function stage(code: string, name: string, pc: number | null, empty: boolean,
    operation: { op: string; text: string } | null, flush = 0) {
    const held = (code === 'IF' || code === 'ID') && stall;
    const state = pc == null ? 'unavailable' : empty ? 'empty'
      : held ? 'stall' : flush ? 'flush' : 'active';
    const op = pc == null ? '—' : empty ? 'Empty' : operation?.op ?? '—';
    const text = pc == null ? 'Unavailable' : empty ? 'Empty stage'
      : `PC 0x${hex(pc)} · ${operation?.text ?? 'Operation unavailable'}`;
    return { code, name, state, op, pc: pc == null || empty ? null : hex(pc), text };
  }

  const stages = [
    stage('IF', 'Fetch', fetch, false, instruction(pin('if_inst_decoded'), fetch), flushFetch ?? 0),
    stage('ID', 'Decode', decode, (pin('id_opcode') ?? decode) === 0,
      instruction(pin('id_inst') ?? pin('debug_inst'), decode), flushDecode ?? 0),
    stage('EX', 'Execute', execute, executeEmpty,
      instruction(pin('ex_inst_word'), execute)),
    stage('MEM', 'Memory', memory, (pin('mem_opcode') ?? memory) === 0, access ? {
      op: access, text: access === 'Pass' ? 'No memory access' : `${access}${address == null ? '' : ` at 0x${hex(address)}`}`
    } : null),
    stage('WB', 'Writeback', writeback, writeback === 0, wb)
  ];
  const paths = [pin('forward_a'), pin('forward_b')];
  const sources = [paths.includes(1) && 'Memory', paths.includes(2) && 'Writeback'].filter(Boolean);
  const occupied = stages.some(s => s.state === 'unavailable') ? null : stages.filter(s => s.pc != null).length;
  let status = 'No stall or flush';
  if (stall) status = 'Stall · Waiting for a load';
  else if (flushFetch && flushDecode) status = 'Flush · Redirecting fetch';
  else if (flushFetch || flushDecode) status = flushFetch ? 'Flush · Fetch' : 'Flush · Decode';
  else if (sources.length) status = `Forwarding · ${sources.join(' + ')} → Execute`;
  else if (occupied == null) status = 'Stage data unavailable';
  else if (stall == null || flushFetch == null || flushDecode == null) status = 'Control signals unavailable';
  return { stages, occupied, status };
}

export function renderPipeline(container: HTMLElement, sim: PipelinePins | null) {
  const { stages, occupied, status } = readPipeline(sim);
  render(html`<style>${style}</style>
    <div class="pipe-row" role="group" aria-label="RV32 pipeline">
      ${stages.map(s => html`<div data-stage=${s.code} data-state=${s.state}
          title=${`${s.name} · ${s.text}`} role="group" aria-label=${`${s.name} · ${s.text}`}>
        <span class="pipe-name">${s.name}</span><span class="pipe-short">${s.code}</span>
        <b class="pipe-op">${s.op}</b>
        <span class="pipe-pc">${s.pc ? html`<span>${s.pc.slice(0, 4)}</span>${s.pc.slice(4)}` : '—'}</span>
      </div>`)}
    </div>
    <div class="pipe-summary">
      <span class="pipe-status">${status}</span>
      <span>${occupied == null ? '' : `${occupied}/5 occupied`}</span>
    </div>`, container);
}

const style = String.raw`
  #ioTab.is-inset #pipelineDisplay { display: none; }
  #pipelineDisplay {
    padding: 10px clamp(6px, 2.5cqw, 16px) 8px;
    border-bottom: 1px solid var(--line);
    color: var(--muted);
    font: 500 clamp(11px, 2cqw, 13px)/1.25 var(--ui);
  }
  .pipe-row {
    --gap: clamp(6px, 2cqw, 14px);
    display: grid;
    grid-template-columns: repeat(5, minmax(0, 1fr));
    gap: var(--gap);
  }
  .pipe-row [data-stage] {
    --tone: var(--accent);
    position: relative;
    display: grid;
    gap: 3px;
    padding: 6px 0;
    text-align: center;
    border-radius: 7px;
    border: 1px solid color-mix(in srgb, var(--tone) 42%, var(--line));
    background: color-mix(in srgb, var(--tone) 6%, var(--bg-1));
  }
  .pipe-row [data-stage="EX"] { --tone: var(--violet); }
  .pipe-row :is([data-stage="MEM"], [data-stage="WB"]) { --tone: var(--live); }
  .pipe-row [data-state="stall"] { --tone: var(--warn); }
  .pipe-row [data-state="flush"] { --tone: var(--rose); }
  .pipe-row :is([data-state="empty"], [data-state="unavailable"]) {
    --tone: var(--muted);
    border-color: var(--line);
    background: var(--bg-0);
  }
  .pipe-row [data-state="unavailable"] { border-style: dashed; }
  .pipe-row [data-stage]:not(:last-child)::after {
    content: '';
    position: absolute;
    top: 50%;
    left: calc(100% + var(--gap) / 2);
    width: 4px;
    height: 4px;
    border: solid var(--muted);
    border-width: 1px 1px 0 0;
    transform: translate(-50%, -50%) rotate(45deg);
  }
  .pipe-op, .pipe-pc {
    font: 460 clamp(9px, 2.8cqw, 12px)/1.25 var(--mono);
    text-rendering: geometricPrecision;
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
  }
  .pipe-op { font-size: clamp(10px, 3cqw, 14px); font-weight: 600; color: var(--tone); }
  .pipe-summary { display: flex; justify-content: space-between; gap: 6px; margin-top: 7px; }
  .pipe-status { color: var(--text); }
  .pipe-short { display: none; }
  @container (max-width: 405px) {
    .pipe-name { display: none; }
    .pipe-short { display: block; }
    .pipe-row [data-stage]:not(:last-child)::after { width: 3px; height: 3px; }
  }
  @container (max-width: 337px) {
    .pipe-summary > span:last-child { display: none; }
  }
  @container (max-width: 292px) {
    .pipe-pc span { display: none; }
    .pipe-pc:has(span)::before { content: '…'; }
    .pipe-op { font-size: 9px; }
  }
`;
