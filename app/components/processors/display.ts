import { html, nothing, render } from 'lit';
import { HistoricalDisplay } from './historical_display';
import { historicalPanels } from './historical_models';
import { isHistorical } from './history';
import { chip8 } from './chip8';
import { convolution, firstPixel } from './convolution';
import { experiments, firstDigit, isProcessor, variantIndex, type Processor } from './experiments';
import { Recognition } from './recognition';
import { MNIST_STYLE } from './recognition_style';
import { PROCESSOR_STYLE } from './style';

type Pins = { peek(name: string): number; processorVariant?: number; dlaMemory?: Uint8Array };
const digits = new Intl.NumberFormat('en-US');
const format = (n: number) => digits.format(n);
const hex = (n: number) => '0x' + (n >>> 0).toString(16).padStart(8, '0');
const bit = (word: number, i: number) => (word >>> i) & 1;
const range = (count: number) => Array.from({ length: count }, (_, i) => i);
const steps = ['started', 'arrived', 'left', 'faults', 'store1', 'store2', 'store3', 'store4', 'good'];
const stageNames = ['Booting', 'Started', 'At barrier', 'Released', 'Address translation', 'Store 1',
  'Store 2', 'Store 3', 'Store 4', 'Good trap'];
const stageColor = ['idle', 'start', 'wait', 'go', 'go', 'store', 'store', 'store', 'store', 'pass'];

// Feed the same display from two deliberately separate sources. Moving
// the comparison slider never sends a clock or memory command to the worker.
export function strandStages(pins: Pins, at?: number) {
  if (at != null) return chip8.map(times => times.filter(t => t <= at).length);
  const masks = steps.map(name => pins.peek(name));
  return range(32).map(i => masks.reduce((stage, mask, j) => bit(mask, i) ? j + 1 : stage, 0));
}

function stats(...values: [string, string][]) {
  return html`<div class="proc-stats">${values.map(([name, value]) => html`
    <div><span>${name}</span><strong>${value}</strong></div>`)}</div>`;
}

function pixels(p: Pins) {
  const pattern = p.peek('pattern');
  const done = p.peek('pixels');
  return html`
    <div class="proc-chart">
      <div class="proc-caption"><span>Input · ${hex(pattern)}</span><span>Low bit first →</span></div>
      <div class="proc-pixels" role="img" aria-label=${done + ' of 32 pixels processed'}>
        ${range(32).map(i => html`<div data-lit=${bit(pattern, i)}
          data-step=${i < done ? 'done' : i === done ? 'next' : 'todo'}
          title=${'Bit ' + i + ' · ' + (bit(pattern, i) ? 'lit' : 'dark')}>
          <i></i><small>${i}</small></div>`)}
      </div>
    </div>
    ${stats(['Loop', done + '/32 pixels'], ['Branch unit', p.peek('recoveries') + ' recoveries'],
      ['Retired', p.peek('commits') + ' instructions'])}
    <p>${p.peek('stores') === 2
      ? 'Mailbox ' + p.peek('result') + ' → ' + p.peek('check') + '. Try a different order with the same number of lit pixels.'
      : p.peek('ones') + ' lit so far. Each bright pixel adds one. Recoveries include the loop branch.'}</p>`;
}

function raster(p: Pins, inverse: boolean) {
  const mask = p.peek(inverse ? 'inverted' : 'drawn');
  const prefix = inverse ? 'inverse' : 'rows';
  const rows = [p.peek(prefix + '_lo'), p.peek(prefix + '_hi')];
  return html`<div class="proc-raster" data-inverse=${String(inverse)}>
    <span>${inverse ? 'Inverse' : 'Rows'}</span>
    ${range(8).map(i => html`<div data-drawn=${bit(mask, i)} title=${'Strand ' + i}>
      ${range(8).map(j => html`<i data-lit=${bit(rows[i >> 2], 8 * (i & 3) + (7 - j))}></i>`)}
    </div>`)}
  </div>`;
}

function strands(p: Pins) {
  const picks = range(8).map(i => p.peek('pick' + i));
  const max = Math.max(1, ...picks);
  return html`
    <div class="proc-chart proc-t2">
      <div class="proc-picks">
        <span>Strand picks</span>
        ${picks.map((value, i) => html`<div data-enabled=${bit(p.peek('enabled'), i)}
          data-group=${i >> 2} data-pick=${bit(p.peek('pick'), i)}>
          <b>${i < 4 ? 'A' : 'B'}${i}</b><i><u style=${'width:' + 100 * value / max + '%'}></u></i>
          <small>${value}</small></div>`)}
      </div>
      ${raster(p, false)}${raster(p, true)}
    </div>
    ${stats(['Scheduler', p.peek('dual_picks') + ' dual picks'], ['RAM', p.peek('stores') + ' stores'])}
    <p>One pick from each group can occur on the same clock. A row appears when RAM accepts the store.</p>`;
}

function chains(p: Pins) {
  const times = range(4).map(i => p.peek('mul' + i));
  const groups = p.peek('groups');
  const group = times[0] && !times[3] ? groups + 1 : groups;
  return html`
    <div class="proc-chart">
      <div class="proc-caption"><span>Group ${group} / 16</span><span>Clocks from first completion</span></div>
      <div class="proc-chain">
        <div><span></span>${range(16).map(n => html`<small>${n}</small>`)}</div>
        ${times.map((tick, i) => html`<div title=${'PC 0x' + (64 + 4 * i).toString(16) + (tick ? ' · clock index ' + tick : '')}>
          <span>r${4 + (p.peek('chains') === 1 ? 0 : i)}</span>
          ${range(16).map(n => html`<i data-done=${String(!!tick && n === tick - times[0])}></i>`)}
        </div>`)}
      </div>
    </div>
    ${stats(['Loop multiplies', p.peek('multiplies') + '/64'], ['Last span', groups ? p.peek('span') + ' clocks' : '—'],
      ['Product', p.peek('stores') ? hex(p.peek('result')) : '—'])}
    <p>${p.peek('stores') === 2
      ? 'Reload + 1 = ' + hex(p.peek('check')) + '. Compare the multiply span and total clock count separately.'
      : 'Each row marks a completed multiply. The final three multiplies combine the accumulators.'}</p>`;
}

function barrier(p: Pins, at?: number) {
  const stages = strandStages(p, at);
  const count = (n: number) => stages.filter(s => s >= n).length;
  const stores = at == null ? p.peek('stores') : stages.reduce((n, s) => n + Math.min(4, Math.max(0, s - 4)), 0);
  return html`
    <div class="proc-chart">
      <div class="proc-cores">
        ${range(8).map(core => html`<div><span>C${core}</span>
          ${range(4).map(n => {
            const i = core * 4 + n;
            return html`<b data-stage=${stageColor[stages[i]]}
              title=${'Strand ' + i + ' · ' + stageNames[stages[i]]}>${i}</b>`;
          })}</div>`)}
      </div>
      <div class="proc-key">${[1, 2, 3, 5, 9].map(i => html`
        <span><i data-stage=${stageColor[i]}></i>${i === 5 ? 'Storing' : stageNames[i]}</span>`)}</div>
    </div>
    ${stats(['Barrier', count(2) + '/32 arrived'], ['Translated', stores + ' stores'], ['Passed', count(9) + ' good traps'])}
    ${at != null ? nothing : html`<p>${p.peek('checked') ? 'L2 verified · Barrier byte ' + p.peek('barrier') +
      ' and 32 result words passed all ' + p.peek('checked') + ' byte checks.'
      : !p.peek('ready') ? 'Cold boot · ' + format(p.peek('pad_events')) + ' pad events. A full run takes several minutes.'
      : count(9) === 32 ? 'All strands passed. Draining outstanding stores before checking L2.'
      : count(3) + ' strands released. Each writes one word four times. The first address translation fault is excluded.'}</p>`}`;
}

export class ProcessorDisplay {
  private id?: Processor;
  private history?: HistoricalDisplay;
  private at?: number;
  private variant = 0;
  private selection = firstPixel;
  private recognition!: Recognition;
  private lastCycles = 0;
  private results = new Map<number, number>();

  constructor(private root: HTMLElement, private source: HTMLAnchorElement, private assembly: HTMLAnchorElement) {}

  release() { this.history?.suspend(); }

  dispose() {
    this.history?.dispose();
    this.history = undefined;
  }

  load(runner: string) {
    this.dispose();
    this.id = isProcessor(runner) ? runner : undefined;
    this.at = undefined;
    this.lastCycles = 0;
    this.results.clear();
    this.recognition = new Recognition(this.root);
    this.selection = firstPixel;
    this.root.hidden = this.source.hidden = this.assembly.hidden = !this.id;
    if (!this.id) {
      render(nothing, this.root);
      return;
    }
    if (isHistorical(this.id)) {
      this.history = new HistoricalDisplay(this.root, this.id);
      const first = historicalPanels[this.id].guest[0];
      this.assembly.hidden = !first;
      if (first) {
        this.assembly.textContent = this.id === 'hp35' ? 'Key sequence' : 'Demo code';
        this.assembly.href = './assets/processors/' + this.id + '/' + first + '.txt';
      }
    }
    this.variant = variantIndex(this.id, new URLSearchParams(location.search));
    this.source.href = './assets/processors/' + this.id + '/source.tar.gz';
    this.source.download = this.id + '-source.tar.gz';
    this.source.textContent = this.id.startsWith('sparc_') ? 'Model source · GPLv2' : 'Model source';
  }

  paint(p: Pins, running: boolean) {
    const id = this.id;
    if (!id) return;
    if (this.history) return this.history.paint(p, running);
    const exp = experiments[id];
    this.variant = p.processorVariant ?? this.variant;
    const name = id === 'sparc_t1' ? 'tso_false_sharing_8c_veryshort' : id === 'sparc_t2' ? 't2'
      : id === 'a2o' ? 'a2o-' + exp.variants[this.variant].id : 'boom';
    const mnist = id === 'nvdla' && this.variant >= firstDigit;
    this.assembly.textContent = mnist ? 'CNN code' : id === 'nvdla' ? 'Layer code' : 'Assembly';
    const code = mnist ? 'mnist.hpp.txt' : id === 'nvdla' ? 'layer.hpp.txt' : name + '.s.txt';
    this.assembly.href = './assets/processors/' + id + '/' + code;
    const cycles = p.peek('cycles');
    if (running || cycles !== this.lastCycles) this.at = undefined;
    this.lastCycles = cycles;
    const recorded = this.at != null;
    const status = recorded ? 'recorded' : ['ready', 'passed', 'failed', 'timeout'][p.peek('status')];
    if (status === 'passed') this.results.set(this.variant, cycles);
    const label = status === 'ready' ? running ? 'Running' : cycles || (id === 'sparc_t1' && p.peek('pad_events')) ? 'Paused' : 'Ready'
      : status === 'passed' ? 'Verified' : status === 'recorded' ? 'Recorded' : status === 'timeout' ? 'Timed out' : 'Check failed';
    const select = (at?: number) => {
      this.at = at;
      this.paint(p, false);
    };
    const link = (variant: string) => {
      const params = new URLSearchParams({ runner: id, demo: id === 'nvdla' && !mnist ? 'filters' : exp.demo, variant });
      const speed = new URLSearchParams(location.search).get('speed');
      if (speed === 'slow' || speed === 'max') params.set('speed', speed);
      return '?' + params;
    };
    if (mnist) {
      render(html`
        <style>${PROCESSOR_STYLE}${MNIST_STYLE}</style>
        <section class="proc proc-mnist" data-status=${status} aria-label="MNIST digit recognition">
          ${this.recognition.render(p, this.variant, label, link, () => this.paint(p, running))}
        </section>`, this.root);
      return;
    }
    const variants = id === 'nvdla' ? exp.variants.slice(0, firstDigit) : exp.variants;
    render(html`
      <style>${PROCESSOR_STYLE}</style>
      <section class="proc" data-status=${status} aria-label=${exp.label + ' experiment'}>
        <div class="proc-top">
          <strong>${label}</strong>
          ${id === 'nvdla' ? html`<a class="dla-mnist-link" href="?runner=nvdla&demo=mnist">MNIST demo</a>` : nothing}
          <span>${format(this.at ?? cycles)} clocks</span>
        </div>
        <nav aria-label="Experiment">
          ${id === 'sparc_t1' ? html`
            <button data-live aria-pressed=${String(!recorded)} @click=${() => select()}>Live chip</button>
            <button data-recorded ?disabled=${running} aria-pressed=${String(recorded)}
              @click=${() => select(22398)}>${running ? 'Pause for recording' : 'Recorded run'}</button>`
          : variants.map((v, i) => html`<a data-variant=${v.id} data-index=${i} href=${link(v.id)} title=${v.description}
              aria-current=${i === this.variant ? 'page' : nothing}>
              ${v.label}${this.results.has(i) ? html`<small>${format(this.results.get(i)!)} clocks</small>` : nothing}</a>`)}
        </nav>
        ${id === 'nvdla' ? convolution(p, this.selection, next => {
          this.selection = next;
          this.paint(p, running);
        }) : id === 'boom' ? pixels(p) : id === 'sparc_t2' ? strands(p) : id === 'a2o' ? chains(p) : barrier(p, this.at)}
        ${recorded ? html`<label class="proc-scrub">Native recording · Live chip unchanged
          <input type="range" aria-label="Recorded clock" min="0" max="27168" .value=${String(this.at)}
            @input=${(event: Event) => select((event.target as HTMLInputElement).valueAsNumber)} />
        </label>` : nothing}
      </section>`, this.root);
  }
}
