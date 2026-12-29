import { html, nothing } from 'lit-html';
import { unsafeHTML } from 'lit-html/directives/unsafe-html.js';
import { renderBlockDiagram, renderTiming, type DiagramBlock, type DiagramLink } from '@circt/visualizer';
import type { Demo, Sample } from './protocol';
import { Samples } from './samples';
import { icon } from './icons';
import probes from './models/probes.json';

declare const WEB_SOURCE_REF: string;

type Probe = { label: string; bits: number; code: string; url: string };
type Path = [source: string, block: string, target: string];

// Selected paths through a design. The architecture view deliberately omits
// unrelated ports. A block represents logic, not a second simulator.
const paths: Record<Demo, Path[]> = {
  gates: [['a','XOR','xor_out'], ['b','AND','and_out']],
  adder: [['propagate_bit','XOR','sum'], ['generate_bit','OR','cout'], ['carry_in_bit','OR','cout'],
    ['a','XOR','propagate_bit'], ['b','AND','generate_bit'], ['cin','AND','carry_in_bit']],
  counter: [['count','Add 1','count'], ['rst','Clear','count']],
  register: [['d','Register','q'], ['en','Hold / load','q'], ['rst','Clear','q']],
  ram: [['addr','Read port','dout'], ['din','RAM cell','dout'], ['we','Write port','dout']],
  alu: [['a','ALU','result'], ['result','Flags','zero'], ['result','Flags','negative'], ['b','Adder','overflow'],
    ['op','ALU','cout'], ['cin','ALU','result']],
  pipeline: [['mem_rd_addr','Bypass','forward_a'], ['ex_mem_read','Interlock','stall'], ['branch_taken','Redirect','flush_if_id'],
    ['wb_rd_addr','Bypass','forward_b'], ['ex_rs1_addr','Bypass','forward_a'], ['ex_mem_read','Interlock','flush_id_ex']],
  cpu: [['pc_out','Addr mux','mem_addr'], ['alu__result','ACC load','acc_out'], ['alu__a','ALU','alu__result'],
    ['alu__b','ALU','alu__result'], ['acc_out','Data mux','mem_data_out'], ['state_out','Control','mem_write_en'],
    ['acc__en','Accumulator','acc_out'], ['alu__a','ALU','alu__cout'], ['alu__a','ALU','alu__overflow'],
    ['mem_data_latched','ALU B','alu__b'], ['state_out','Control','mem_read_en'],
    ['decoder__instruction','Decode','decoder__sta_indirect'], ['indirect_addr','Addr mux','mem_addr'],
    ['alu__result','Zero flag','zero'], ['state_out','Control','halted']],
  mos6502: [['addr','Read','data'], ['opcode','Decoder','mode'], ['opcode','Decoder','baseCycles'],
    ['data','Addr latch','latch'], ['pc','Addr mux','nextAddr'], ['mode','Control','loadLo'], ['mode','Control','loadHi'],
    ['data','Operand','operand'], ['state','Fetch','sync'], ['state','Control','rw'], ['effective','PC load','pc']],
  apple2: [['pc','Fetch','opcode'], ['x','Index','addr'], ['a','Store','byte'], ['opcode','Control','we']],
  riscv: [['debug_pc','Fetch','debug_inst'], ['branch_target','PC mux','pc_next'], ['rs1_data','ALU','alu_result'],
    ['alu_result','Writeback','rd_data'], ['branch_taken','PC mux','pc_next'], ['debug_inst','Decode','reg_write_final'],
    ['alu_result','Translate','data_addr'], ['debug_inst','Store mux','data_wdata'], ['data_eff_perm_w','Protection','data_we'],
    ['data_ptw_addr1','PTE read','data_ptw_pte1'], ['data_ptw_addr0','PTE read','data_ptw_pte0'],
    ['data_ptw_pte1','Page walk','data_ptw_addr0'], ['data_page_fault','Protection','data_we'],
    ['trap_taken','PC mux','pc_next']],
  gameboy: [['debug_pc','Fetch','debug_ir'], ['joystick','Wake','debug_clken'], ['boot_rom_addr','Boot ROM','boot_rom_do'],
    ['debug_clken','SM83','debug_t_state'], ['debug_ir','Execute','debug_acc']]
};

export class Inspection {
  private definitions: Record<string, Probe>;
  private history: Samples;
  private index = -1;
  private compare = -1;
  private signal: string;
  private mode: 'path' | 'timing' = 'path';

  constructor(private demo: Demo, preset: string, private update: (signal: string, historical: boolean) => void) {
    this.definitions = probes[demo];
    this.history = new Samples(demo);
    const initial: Record<string,string> = { keyboard: 'byte', hash: 'mem_addr', x: 'mem_addr', absolute: 'mode', stripes: 'lcd_data_gb', stop: 'joystick', store: 'data_we', registers: 'rd_data' };
    this.signal = initial[preset] ?? Object.keys(this.definitions)[0];
    if (preset === 'stripes') this.mode = 'timing';
  }

  record(sample: Sample, initial?: Sample[]) {
    // Retain the identity of a marked edge when the 64-row window moves.
    const marked = this.history.rows[this.compare]?.ticks;
    const selected = this.history.rows[this.index]?.ticks;
    if (initial && this.demo === 'counter') for (const row of initial) this.history.record(row);
    const before = this.history.rows.at(-1)?.ticks;
    this.history.record(sample);
    const rows = this.history.rows;
    if (before !== undefined && rows.at(-1)!.ticks < before) this.live(true);
    else {
      if (selected !== undefined) this.index = rows.findIndex(row => row.ticks === selected);
      if (marked !== undefined) this.compare = rows.findIndex(row => row.ticks === marked);
    }
    if (this.demo === 'mos6502' && sample.pins[this.signal] === undefined) this.signal = 'nextAddr';
  }

  live(reset = false) {
    this.index = -1;
    if (reset) this.compare = -1;
  }

  pick(signal: string) {
    if (!Object.hasOwn(this.definitions, signal)) return;
    this.signal = signal;
    this.update(signal, this.index !== -1);
  }

  cursor(index: number) {
    if (!Number.isInteger(index) || index < -1 || index >= this.history.rows.length) return;
    this.index = index;
    this.mode = 'timing';
    this.update(this.signal, index !== -1);
  }

  atTick(ticks: number) {
    this.cursor(this.history.rows.findIndex(row => row.ticks === ticks));
  }

  detail() {
    const { rows, unit } = this.history;
    const index = this.index < 0 ? rows.length - 1 : this.index;
    const { ticks, pins } = rows[index];
    return { ticks, pins, unit, signal: this.signal, live: this.index === -1, index };
  }

  private value(pin: string, sample: Sample) {
    const n = sample.pins[pin], bits = this.definitions[pin].bits;
    if (n === undefined) return null;
    return bits <= 4 ? n : '0x' + (n >>> 0).toString(16).toUpperCase().padStart(Math.ceil(bits / 4),'0');
  }

  private diagram(sample: Sample) {
    const blocks: DiagramBlock[] = [], links: DiagramLink[] = [];
    const values: Record<string, string | number | null> = {};
    const { signal } = this;
    let all = paths[this.demo];
    if (this.demo === 'apple2' && sample.pins.program === 1) {
      all = [['a','Store','byte'], ['pc','Fetch','opcode'], ['opcode','Control','we'], ['opcode','Address','addr']];
    }
    if (this.demo === 'mos6502') {
      all = sample.pins.program === 1 ? [...all, ['operand','Absolute','effective']] :
        [...all, ['latch','Indirect','effective'], ['operand','Pointer','ptrHi'], ['ptrHi','Addr mux','nextAddr']];
    }
    if (this.demo === 'gates' && signal.endsWith('_out')) {
      all = [['a',signal.slice(0, -4).toUpperCase(),signal]];
    }
    const first = all.find(row => row[0] === signal || row[2] === signal);
    // A pin with no representative schematic (e.g. a PPU strobe) still has
    // a real waveform. Never draw an invented data dependency for it.
    if (!first) return null;
    const other = all.find(row => row !== first && row[0] === first[2] && row[1] !== first[1]) ??
      all.find(row => row !== first && row[2] === first[0] && row[1] !== first[1]) ??
      all.find(row => row !== first && row[1] !== first[1]);
    const show = other ? [first, other] : [first];
    show.forEach(([from, label, to], i) => {
      const y = 5 + 68 * i;
      const group = this.demo + '.' + label;
      const base = String(i);
      blocks.push({ id: base, x: 153, y, width: 102, height: 56, label, group });
      for (const [pin, side] of [[from, 'in'], [to, 'out']] as const) {
        const { label, bits } = this.definitions[pin];
        const id = base + side;
        blocks.push({ id, x: side === 'in' ? 3 : 291, y, width: 114, height: 56, label, group, signal: pin });
        links.push({ signal: pin, from: side === 'in' ? id : base, to: side === 'in' ? base : id, bits });
        values[pin] = this.value(pin, sample);
      }
    });
    return renderBlockDiagram({ title: 'Selected signal paths', width: 408, height: 68 * show.length,
      blocks, links }, values, { probe: signal });
  }

  view(narrow: boolean) {
    const { rows, unit } = this.history;
    const { index, live, signal } = this.detail();
    const selected = rows[index];
    const def = this.definitions[signal];
    const source = def.url.replace('/circt-web/blob/main/', '/circt-web/blob/' + WEB_SOURCE_REF + '/');
    const lines = def.code.split('\n');
    const excerpt = lines.length > 4 ? lines.slice(0,3).join('\n') + '\n…' : def.code;
    const keys = Object.keys(this.definitions).filter(name => rows.some(row => row.pins[name] !== undefined));
    const pins = [signal, ...keys.filter(k => k !== signal)].slice(0, 4);
    const count = narrow ? 5 : 9;
    const start = Math.max(0, Math.min(rows.length - count, index - Math.floor(count / 2)));
    const visible = rows.slice(start, start + count);
    const compare = this.compare >= start && this.compare < start + visible.length ? this.compare - start : undefined;
    const diagram = this.mode === 'path' ? this.diagram(selected) : null;
    const graphic = diagram ?? renderTiming({
      title: 'Samples by ' + unit, unit, width: narrow ? 344 : 610, cursor: index - start, compare,
      times: visible.map(row => row.ticks), probe: signal,
      lanes: pins.map(pin => ({ name: this.definitions[pin].label, id: pin, bus: this.definitions[pin].bits > 1,
        samples: visible.map(row => this.value(pin, row)) }))
    });
    const jump = (delta: number) => {
      for (let i = index + delta; i >= 0 && i < rows.length; i += delta) {
        if (rows[i].pins[signal] !== selected.pins[signal] && rows[i].pins[signal] !== undefined) return i;
      }
      return -1;
    };
    const previous = jump(-1), next = jump(1);
    const choose = (e: Event) => {
      const node = (e.target as Element).closest('[data-signal]');
      if (node) this.pick(node.getAttribute('data-signal')!);
    };
    const row = this.compare < 0 ? null : rows[this.compare];
    const downloadTrace = () => {
      const blob = new Blob([this.history.csv(keys)], { type: 'text/csv;charset=utf-8' });
      const file = document.createElement('a');
      file.href = URL.createObjectURL(blob);
      file.download = 'circt-' + this.demo + '-trace.csv';
      file.click();
      setTimeout(() => URL.revokeObjectURL(file.href), 1000);
    };
    return html`<section class="inspection" aria-label="Signal inspector">
      <div class="inspect-bar">
        <label>Probe
          <select aria-label="Probe signal" .value=${signal} @change=${(e: Event) => this.pick((e.target as HTMLSelectElement).value)}>
            ${keys.map(k => html`<option value=${k} ?selected=${signal === k}>${k}</option>`)}
          </select>
        </label>
        <div class="inspect-mode" role="group" aria-label="Inspection view">
          ${(['path','timing'] as const).map(m => html`<button aria-pressed=${String(m === this.mode)}
            @click=${() => {
              this.mode = m;
              this.update(signal, this.index !== -1);
            }}>${m === 'path' ? 'Path' : 'Timing'}</button>`)}
        </div>
      </div>
      <div class="instrument ${diagram ? 'blocks' : 'waves'}" @click=${choose}>${unsafeHTML(graphic)}</div>
      ${!diagram && this.mode === 'path' ? html`<p>Showing the sampled pin directly. No path diagram for this signal.</p>` : nothing}
      <div class="inspect-slider">
        <button title="Previous change" aria-label="Previous change" ?disabled=${previous < 0}
          @click=${() => this.cursor(previous)}>←</button>
        <input type="range" min="0" max=${rows.length - 1} step="1" .value=${String(index)}
          aria-label="Inspect sampled history" aria-valuetext=${unit + ' ' + selected.ticks}
          @input=${(e: Event) => this.cursor((e.target as HTMLInputElement).valueAsNumber)}>
        <button title="Next change" aria-label="Next change" ?disabled=${next < 0}
          @click=${() => this.cursor(next)}>→</button>
        <button aria-pressed=${String(!!row)} @click=${() => {
          this.compare = row ? -1 : index;
          if (!row) this.cursor(index);
          else this.update(signal, !live);
        }}>${row ? 'Clear' : 'Mark'}</button>
        <button aria-pressed=${String(live)} @click=${() => this.cursor(-1)}>Live</button>
      </div>
      <div class="inspect-value">
        <span>${live ? 'Live' : 'History'} · ${unit} ${selected.ticks}</span>
        <output>${row ? (this.value(signal,row) ?? '—') + ' @ ' + row.ticks + ' → ' : ''}${this.value(signal,selected) ?? '—'}</output>
        <button aria-label="Download trace as CSV" title="Download all retained samples" @click=${downloadTrace}>CSV ↓</button>
      </div>
      <a class="inspect-code" href=${source} title="Open the Ruby implementation" target="_blank" rel="noopener">
        <code>${excerpt}</code><span>Ruby ${icon('arrow')}</span>
      </a>
    </section>`;
  }
}
