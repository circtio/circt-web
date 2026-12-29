import { bookFor, checkpointFor } from './books/catalog';
import { html, nothing } from 'lit-html';
import { unsafeHTML } from 'lit-html/directives/unsafe-html.js';
import { renderTiming } from '@circt/visualizer';
import type { Condition, Demo, Sample, Stop } from './protocol';
import { Samples } from './samples';
import { chooseProbes, schematicView } from './schematic';
import { MAX_PROBES, type EmbedOptions } from './options';
import { TestPanel } from './test_panel';
import { icon } from './icons';
import probes from './models/probes.json';

declare const WEB_SOURCE_REF: string;

type Probe = { label: string; bits: number; code: string; url: string };
type Actions = { paint(): void; pause(): void; test(): void; until(condition: Condition): void };
type Mode = 'Waveforms' | 'Trace' | 'Tests';

// Starting probes, in reading order. Only pins present in the measured
// samples are rendered. Selecting a different probe adds it to this group.
const groups: Record<Demo, string[]> = {
  gates: ['a','b','xor_out'],
  adder: ['a','b','cin','propagate_bit','generate_bit','carry_in_bit','sum','cout'],
  counter: ['count','rst'],
  register: ['d','en','rst','q'],
  ram: ['addr','din','we','dout'],
  alu: ['a','b','result','cout','overflow'],
  pipeline: ['ex_mem_read','forward_a','stall','flush_if_id','flush_id_ex'],
  cpu: ['pc_out','acc_out','mem_addr','mem_data_out','mem_write_en'],
  mos6502: ['pc','addr','data','latch','sync'],
  apple2: ['pc','x','addr','byte','we'],
  riscv: ['debug_pc','debug_inst','branch_target','branch_taken','pc_next'],
  gameboy: ['debug_pc','debug_ir','debug_acc','joystick','debug_clken']
};
const presetGroups: Record<string, string[]> = {
  fetch: ['debug_pc','debug_t_state','boot_rom_addr','boot_rom_do','debug_ir'],
  stripes: ['lcd_on','lcd_vsync','lcd_data_gb','debug_pc'],
  stop: ['joystick','debug_clken','debug_pc','debug_ir','debug_acc'],
  registers: ['debug_pc','debug_inst','reg_write_final','rd_data','rs1_data'],
  store: ['debug_pc','data_addr','data_wdata','data_we','data_page_fault'],
  absolute: ['addr','data','mode','operand','pc'],
  keyboard: ['pc','a','addr','byte','we']
};

export class Inspection {
  readonly suite: TestPanel;
  private definitions: Record<string, Probe>;
  private history: Samples;
  private index = -1;
  private compare = -1;
  private signal: string;
  private mode: Mode = 'Waveforms';
  private group: readonly string[];
  private defaults: readonly string[];
  private configured: boolean;
  private collapsed = false;
  private gateOut = 'xor_out';
  private expected = '';
  private result = '';
  private failure = false;
  private decimal = false;
  private pending = false;
  private ended = false;
  private program = false;
  private scrollToSelection = false;

  constructor(private demo: Demo, preset: string, private update: (signal: string, historical: boolean) => void,
              private actions: Actions, { probes: list, probe, checkpoint }: EmbedOptions = {}) {
    this.definitions = probes[demo];
    const book = bookFor(demo, preset);
    this.program = !!book;
    const point = book && checkpointFor(book, checkpoint);
    this.history = new Samples(demo, book?.unit);
    this.defaults = point?.probes ?? presetGroups[preset] ?? groups[demo];
    this.group = list ? list.split(',') : this.defaults;
    this.configured = !!(list || probe || point);
    this.suite = new TestPanel(actions.paint, actions.test);
    const initial: Record<string,string> = { keyboard: 'byte', hash: 'mem_addr', x: 'mem_addr', absolute: 'mode',
      stripes: 'lcd_data_gb', stop: 'joystick', store: 'data_we', registers: 'rd_data' };
    this.signal = probe || (list || point ? this.group[0] : initial[preset] ?? Object.keys(this.definitions)[0]);
    if (demo === 'gates') this.gateOut = this.signal.endsWith('_out') ? this.signal : this.group.at(-1)!;
  }

  record(sample: Sample, initial?: Sample[], stop?: Stop) {
    this.ended = !!sample.ended;
    const marked = this.history.rows[this.compare]?.ticks;
    const selected = this.history.rows[this.index]?.ticks;
    const before = this.history.rows.at(-1)?.ticks;
    if (initial) for (const row of initial) this.history.record(row);
    this.history.record(sample);
    const rows = this.history.rows;
    if (before !== undefined && rows.at(-1)!.ticks < before) this.live(true);
    else {
      if (selected !== undefined) this.index = rows.findIndex(row => row.ticks === selected);
      if (marked !== undefined) this.compare = rows.findIndex(row => row.ticks === marked);
    }
    if (this.demo === 'mos6502' && !this.configured && sample.pins[this.signal] === undefined) this.select('nextAddr');
    if (stop) {
      this.pending = false;
      this.failure = stop.reason !== 'matched';
      const title = stop.reason === 'matched' ? 'Matched' :
        stop.reason === 'ended' ? 'End of program window' : stop.reason === 'halted' ? 'Halted' : 'Limit of 64 samples';
      this.result = this.message(title, stop.signal, stop.expected, sample);
    }
  }

  live(reset = false) {
    this.index = -1;
    this.result = '';
    if (reset) this.compare = -1;
  }

  private select(signal: string) {
    if (this.signal !== signal) {
      this.expected = '';
      this.result = '';
      this.signal = signal;
      if (this.demo === 'gates' && signal.endsWith('_out')) this.gateOut = signal;
    }
  }

  setCheckpoint(defaults: string[], list?: string, probe?: string) {
    this.live(true);
    this.defaults = defaults;
    this.group = list ? list.split(',') : defaults;
    this.configured = true;
    this.collapsed = false;
    this.mode = 'Waveforms';
    this.select(probe || this.group[0]);
  }

  pick(signal: string) {
    if (!Object.hasOwn(this.definitions, signal)) return;
    if (this.demo === 'gates' && this.gateOut === 'not_out' && signal === 'b') return;
    this.select(signal);
    if (this.mode === 'Tests') this.mode = 'Waveforms';
    this.scrollToSelection = true;
    this.update(signal, this.index !== -1);
  }

  cursor(index: number) {
    if (!Number.isInteger(index) || index < -1 || index >= this.history.rows.length) return;
    this.index = index;
    this.result = '';
    if (this.mode === 'Tests') this.mode = 'Waveforms';
    this.scrollToSelection = true;
    this.update(this.signal, index !== -1);
  }

  runUntil(signal: string, expected: number) {
    if (!Object.hasOwn(this.definitions, signal) || !Number.isSafeInteger(expected) ||
        this.history.unit === 'vector' || this.pending) return;
    this.select(signal);
    this.mode = 'Waveforms';
    this.expected = String(expected);
    this.check(true);
  }

  trace() {
    const { rows, unit } = this.history;
    return { rows, unit };
  }

  detail() {
    const { rows, unit } = this.history;
    const index = this.index < 0 ? rows.length - 1 : this.index;
    const { ticks, pins } = rows[index];
    return { ticks, pins, unit, signal: this.signal, live: this.index === -1, index };
  }

  private available() {
    // A host can request an exported pin before the first bus transaction.
    // Keep it selectable and display an unknown reading, never a synthetic zero.
    return Object.keys(this.definitions).filter(name => name === this.signal ||
      (this.configured && this.group.includes(name)) ||
      this.history.rows.some(row => row.pins[name] !== undefined));
  }

  // Copy the displayed channels, including a signal added via a register or
  // host command. Reopening starts a new simulation, never a stale snapshot.
  selection() {
    const fixed = this.demo === 'adder' || this.demo === 'counter';
    return { probe: this.signal, probes: fixed ? undefined : this.channels(this.available()).join(',') };
  }

  // A probe added from the register view must appear on both instruments,
  // even when it isn't one of this program's initial pins.
  private channels(available: string[]) {
    if (this.demo === 'gates') {
      return this.gateOut === 'not_out' ? ['a', this.gateOut] : ['a','b',this.gateOut];
    }
    const visible = this.group.filter(key => available.includes(key));
    if (!visible.includes(this.signal)) visible.unshift(this.signal);
    return visible.slice(0, MAX_PROBES);
  }

  schematic(compact: boolean) {
    const { rows, unit } = this.history;
    const { index, live, signal } = this.detail();
    const available = this.available();
    const names = this.channels(available);
    const edit = () => {
      this.actions.pause();
      this.actions.paint();
      chooseProbes({
        demo: this.demo, available, selected: names, defaults: this.defaults, definitions: this.definitions,
        apply: group => {
          this.group = group;
          this.configured = true;
          this.collapsed = false;
          this.pick(group.includes(this.signal) ? this.signal : group[0]);
        }
      });
    };
    return schematicView({
      demo: this.demo, names, active: signal, selected: rows[index], previous: rows[index - 1],
      unit, compact, history: !live, collapsed: this.collapsed, format: this.format,
      pick: name => this.pick(name), toggle: () => { this.collapsed = !this.collapsed; this.actions.paint(); },
      edit: available.length > 2 ? edit : undefined
    });
  }

  private format = (name: string, n: number | undefined): string => {
    const bits = this.definitions[name]?.bits;
    if (n === undefined) return '—';
    if (!bits || bits <= 4 || this.decimal) return String(n);
    return '0x' + (n >>> 0).toString(16).toUpperCase().padStart(Math.ceil(bits / 4),'0');
  };

  private message(title: string, name: string, expected: number, sample: Sample) {
    return title + ' · ' + this.history.unit + ' ' + sample.ticks + ' · ' + name +
      ' expected ' + this.format(name, expected) + ', actual ' + this.format(name, sample.pins[name]);
  }

  private check(resume: boolean) {
    const { signal, expected: input } = this;
    const bits = this.definitions[signal].bits;
    const text = input.trim();
    const expected = Number(text);
    this.failure = true;
    if (!/^(?:0x[0-9a-f]+|0b[01]+|[0-9]+)$/i.test(text) || expected >= 2 ** bits) {
      this.result = 'Enter an unsigned ' + bits + '-bit value in decimal, hex (0x) or binary (0b).';
    } else if (resume) {
      this.live();
      this.pending = true;
      this.actions.until({ signal, expected });
    } else {
      this.actions.pause();
      const row = this.history.rows[this.detail().index];
      this.failure = row.pins[signal] !== expected;
      this.result = row.pins[signal] === undefined ? 'No measurement for this signal at the selected sample.' :
        this.message(this.failure ? 'FAIL' : 'PASS', signal, expected, row);
    }
    this.actions.paint();
  }

  private waveform(names: string[], narrow: boolean, split: boolean) {
    const { rows, unit } = this.history;
    const { index, signal } = this.detail();
    const longest = Math.max(...names.map(name => this.definitions[name].bits));
    const count = longest > 16 ? (narrow ? 2 : 5) : longest > 8 ? (narrow ? 4 : 8) : (narrow ? 5 : 10);
    const start = Math.max(0, Math.min(rows.length - count, index - Math.floor(count / 2)));
    const visible = rows.slice(start, start + count);
    const compare = this.compare >= start && this.compare < start + visible.length ? this.compare - start : undefined;
    const aligned = split && !this.collapsed &&
      ['cpu','mos6502','apple2','riscv','gameboy','pipeline'].includes(this.demo);
    const rawLabels = aligned && !narrow;
    const lanes = names.map(name => {
      const { label, bits } = this.definitions[name];
      return { name: rawLabels ? name : label, id: name, bus: bits > 1, samples: visible.map(({ pins }) => {
        if (pins[name] === undefined) return null;
        return bits === 1 ? pins[name] : this.format(name, pins[name]);
      }) };
    });
    if (this.demo === 'counter') {
      for (const bit of [3, 2, 1, 0]) lanes.push({
        name: 'Count[' + bit + ']', id: 'count', bus: false,
        samples: visible.map(({ pins }) => (pins.count >> bit) & 1)
      });
    }
    const graphic = renderTiming({
      title: 'Pin samples by ' + unit, unit, width: narrow ? 354 : 624,
      labelWidth: rawLabels ? Math.max(94, ...names.map(n => n.length * 8 + 12)) : 94,
      rowHeight: aligned ? narrow ? 50 : 60 : split && this.demo === 'counter' && !this.collapsed ? 58 : 38,
      interactive: true, cursor: index - start, compare, times: visible.map(row => row.ticks), probe: signal,
      lanes
    });
    const choose = (e: Event) => {
      const node = e.target as Element;
      const pin = node.closest('[data-signal]')?.getAttribute('data-signal');
      if (!pin) return;
      const cell = node.closest('[data-sample]')?.getAttribute('data-sample');
      if (cell == null) this.pick(pin);
      else {
        this.select(pin);
        this.cursor(start + Number(cell));
      }
    };
    return html`<div class="instrument waves" @click=${choose}>${unsafeHTML(graphic)}</div>`;
  }

  // Scroll only the trace viewport on a deliberate seek or probe change.
  // Keep the embedding article and any manual scroll position fixed during playback.
  revealSelection(root: HTMLElement) {
    if (!this.scrollToSelection) return;
    this.scrollToSelection = false;
    const area = root.querySelector<HTMLElement>('.sample-trace');
    if (!area) return;
    const bounds = area.getBoundingClientRect();
    const head = area.querySelector('thead')!;
    const cell = head.querySelector('[aria-pressed=true]')?.parentElement;
    const row = area.querySelector('[data-selected]');
    if (cell) {
      const { left, right } = cell.getBoundingClientRect();
      const first = head.querySelector('th')!.getBoundingClientRect().right;
      area.scrollLeft += left < first ? left - first : Math.max(0, right - bounds.left - area.clientWidth);
    }
    if (row) {
      const { top, bottom } = row.getBoundingClientRect();
      const visible = head.getBoundingClientRect().bottom;
      if (row === row.parentElement!.firstElementChild) area.scrollTop = 0;
      else area.scrollTop += top < visible ? top - visible : Math.max(0, bottom - bounds.top - area.clientHeight);
    }
  }

  private table(names: string[]) {
    const { rows, unit } = this.history;
    const { index, signal } = this.detail();
    return html`<div class="trace-scroll sample-trace" role="region" aria-label="Measured samples" tabindex="0">
      <table><thead><tr><th scope="col">${unit}</th>
        ${names.map(k => html`<th scope="col"><button aria-pressed=${String(k === signal)}
          @click=${() => this.pick(k)}>${k}</button></th>`)}
      </tr></thead><tbody>
        ${rows.slice().reverse().map(({ ticks, pins }, offset) => {
          const i = rows.length - 1 - offset;
          return html`<tr ?data-selected=${i === index} ?data-marked=${i === this.compare} @click=${() => this.cursor(i)}>
            <th scope="row"><button aria-label=${'Select ' + unit + ' ' + ticks}>${ticks}</button></th>
            ${names.map(name => html`<td ?data-changed=${i > 0 && pins[name] !== rows[i-1].pins[name]}>
              ${this.format(name, pins[name])}</td>`)}
          </tr>`;
        })}
      </tbody></table>
    </div>`;
  }

  private downloadTrace(keys: string[]) {
    const results = this.mode === 'Tests';
    const blob = new Blob([results ? this.suite.csv(this.history.unit) : this.history.csv(keys)], { type: 'text/csv;charset=utf-8' });
    const file = document.createElement('a');
    file.href = URL.createObjectURL(blob);
    file.download = 'circt-' + this.demo + (results ? '-tests.csv' : '-trace.csv');
    file.click();
    setTimeout(() => URL.revokeObjectURL(file.href), 1000);
  }

  // The lower part of wide board views has room to inspect other pins.
  // Keep their values on the same clock as the schematic and time cursor.
  private signals(keys: string[], index: number) {
    const { rows, unit } = this.history;
    const sample = rows[index];
    const compare = this.compare >= 0 ? rows[this.compare] : rows[index - 1];
    return html`<div class="signal-watch">
      <div class="signal-window">
        <div class="signal-header"><strong>Signals</strong><span>${unit} ${sample.ticks}</span></div>
        <div class="signal-table" role="region" aria-label="Sampled signal values" tabindex="0">
          <table><thead><tr><th scope="col">Pin</th>
            <th scope="col">${compare ? (this.compare < 0 ? 'Previous' : 'Marked') : 'Bits'}</th>
            <th scope="col">Value</th></tr></thead>
            <tbody>${keys.map(name => {
              const value = sample.pins[name], other = compare?.pins[name];
              const changed = other !== undefined && value !== undefined && other !== value;
              return html`<tr ?data-changed=${changed} ?data-selected=${name === this.signal} @click=${() => this.pick(name)}>
                <th scope="row"><button type="button" aria-pressed=${String(name === this.signal)}
                  aria-label=${'Select signal ' + name}>${name}</button></th>
                <td>${compare ? this.format(name, other) : this.definitions[name].bits}</td>
                <td>${this.format(name, value)}</td>
              </tr>`;
            })}</tbody></table>
        </div>
      </div>
    </div>`;
  }

  view(narrow: boolean, split = false) {
    const { rows, unit } = this.history;
    const { index, live, signal } = this.detail();
    const selected = rows[index];
    const def = this.definitions[signal];
    const source = def.url.replace('/circt-web/blob/main/', '/circt-web/blob/' + WEB_SOURCE_REF + '/');
    const lines = def.code.split('\n');
    const excerpt = lines.length > 4 ? lines.slice(0,3).join('\n') + '\n…' : def.code;
    const keys = this.available().filter(name => !(this.demo === 'gates' && this.gateOut === 'not_out' && name === 'b'));
    const names = this.channels(keys);
    const jump = (delta: number) => {
      for (let i = index + delta; i >= 0 && i < rows.length; i += delta) {
        if (rows[i].pins[signal] !== selected.pins[signal] && rows[i].pins[signal] !== undefined) return i;
      }
      return -1;
    };
    const previous = jump(-1), next = jump(1);
    const row = this.compare < 0 ? null : rows[this.compare];
    const testing = this.mode === 'Tests';
    const csv = testing ? 'Download test results as CSV' : 'Download trace as CSV';
    return html`<section class="inspection" aria-label="Signal inspector">
      <div class="inspect-bar">
        <div class="inspect-mode" role="group" aria-label="Inspection view">
          ${(['Waveforms','Trace','Tests'] as Mode[]).map(m => html`<button aria-pressed=${String(m === this.mode)}
            @click=${() => { this.mode = m; this.scrollToSelection = m === 'Trace'; if (m === 'Tests') this.suite.open(); this.actions.paint(); }}>${m}</button>`)}
        </div>
        <div class="capture">
          ${keys.some(k => this.definitions[k].bits > 4) ? html`
            <button title="Toggle hexadecimal and decimal bus values" aria-label="Bus value format"
              @click=${() => { this.decimal = !this.decimal; this.scrollToSelection = true; this.actions.paint(); }}>
              ${this.decimal ? 'Dec' : 'Hex'}
            </button>` : nothing}
          <button aria-label=${csv} title=${csv} ?disabled=${testing && !this.suite.ready} @click=${() => this.downloadTrace(this.available())}>CSV ↓</button>
        </div>
      </div>
      ${this.mode === 'Tests' ? this.suite.view(unit, this.format) : html`
        <div class="inspect-value">
          <label>Probe
            <select aria-label="Probe signal" .value=${signal} @change=${(e: Event) => this.pick((e.target as HTMLSelectElement).value)}>
              ${keys.map(k => html`<option value=${k} ?selected=${signal === k}>${k}</option>`)}
            </select>
          </label>
          <span>${live ? 'Live' : 'History'} · ${unit} ${selected.ticks}</span>
          <output>${row ? this.format(signal,row.pins[signal]) + ' @ ' + row.ticks + ' → ' : ''}${this.format(signal,selected.pins[signal])}</output>
        </div>
        ${this.mode === 'Trace' ? this.table(names) : this.waveform(names,narrow,split)}
        <div class="sample-note">
          <span>${!this.program && this.demo === 'apple2' ? 'Sampled at each text RAM write' : unit === 'vector' ? 'Input vectors' :
            this.demo === 'gameboy' ? 'LCD dot timestamps' : unit === 'read' ? 'Bus reads' : unit === 'tick' ? 'Master ticks' : 'Clock edges'}</span>
          <span>${rows.length} ${rows.length === 1 ? 'sample' : 'samples'}</span>
        </div>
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
        <form class="assertion" @submit=${(e: Event) => { e.preventDefault(); this.check(false); }}>
          <label><span>${signal} =</span>
            <input type="text" aria-label="Expected value" autocomplete="off" spellcheck="false" maxlength="34"
              placeholder=${def.bits === 1 ? '0 or 1' : def.bits + '-bit value'} .value=${this.expected}
              @input=${(e: Event) => { this.expected = (e.target as HTMLInputElement).value;
                if (this.result) { this.result = ''; this.actions.paint(); } }}>
          </label>
          <button ?disabled=${this.pending} type="submit" title="Compare at the selected sample">Check</button>
          ${unit === 'vector' ? nothing : html`<button ?disabled=${this.pending || this.ended || !!rows.at(-1)?.pins.halted}
            type="button" @click=${() => this.check(true)}
            title="Advance the live simulation up to 64 samples, stopping on a match">Run until</button>`}
        </form>
        <div class="assert-result" ?data-failed=${this.failure} role="status">${this.result}</div>
        <a class="inspect-code" href=${source} title="Open the Ruby implementation" target="_blank" rel="noopener">
          <code>${excerpt}</code><span>Ruby ${icon('arrow')}</span>
        </a>
      `}
      ${split && !this.collapsed && !['gates','adder','counter'].includes(this.demo) ? this.signals(keys, index) : nothing}
    </section>`;
  }
}
