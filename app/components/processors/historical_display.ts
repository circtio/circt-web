import { html, nothing, render } from 'lit';
import { historicalExperiments, historicalPanels } from './historical_models';
import { padBits, validateMedia, type Control, type Historical } from './history';
import { instruments } from './instruments';
import { calculator, count, fibonacci, frontPanel, keypad, pulsePanel, scope, teleprinter, vectors,
  type PanelPins } from './historical_devices';
import { drawScope, drawVideo, pcmOutput, sampleRate } from './historical_output';
import { PanelClock } from './historical_timing';
import { HISTORY_STYLE } from './historical_style';

const hints: Partial<Record<Historical, string>> = {
  atari2600: 'Catch the spark. Fire speeds up its fall.',
  pdp1: 'Hold a switch to change the trace.',
  amiga: 'Steer the sailboat with Left and Right.',
  psx: 'Steer to spin · Up / Down zoom · Cross pauses',
  snes: 'Collect glimmers · B dashes · Start resets'
};
const metrics: Record<Historical, [string, string][]> = {
  atari2600: [['Frames', 'frames'], ['Ship X', 'skimmer'], ['Score', 'score']],
  apollo: [['T01', 't01'], ['Rope reads', 'rope_reads'], ['Core writes', 'core_writes']],
  cray1: [['Issued', 'issued'], ['Stores', 'writes'], ['Cycles', 'cycles']],
  pdp1: [['Dots', 'dots'], ['X', 'x'], ['Y', 'y']],
  amiga: [['Frames', 'frames'], ['Copper', 'copper'], ['Boat X', 'sprite_x']],
  i4004: [['Stored', 'stored'], ['Verified', 'terms'], ['Sum', 'sum']],
  ym2151: [['Writes', 'writes'], ['Samples', 'samples'], ['Crossings', 'crossings']],
  pdp11: [['Retired', 'retired'], ['Rows', 'rows'], ['Bytes', 'chars']],
  psx: [['GTE ops', 'gte_ops'], ['GP0 writes', 'gp0_words'], ['Display starts', 'frames']],
  hp35: [['Keys', 'keys'], ['PC', 'pc'], ['Opcode', 'opcode']],
  altair8800: [['Panel scans', 'scans'], ['OUT FF', 'outputs'], ['TX bytes', 'chars']],
  snes: [['Frames', 'frames'], ['PPU writes', 'ppu_writes'], ['Score', 'pollen']]
};
// Demo positions and scores are RAM locations chosen by the guest. They
// have no predefined meaning after loading a different cartridge.
const mediaMetrics: Partial<typeof metrics> = {
  atari2600: [['Frames', 'frames'], ['Bank', 'bank'], ['Reads', 'reads']],
  amiga: [['Frames', 'frames'], ['Copper', 'copper'], ['Writes', 'writes']],
  snes: [['Frames', 'frames'], ['PPU writes', 'ppu_writes'], ['Cart reads', 'cart_reads']]
};
const demoControls: Partial<Record<Historical, Control[]>> = {
  atari2600: ['Left', 'Right', 'Fire'], amiga: ['Left', 'Right']
};
const extensions: Partial<Record<Historical, string>> = {
  atari2600: 'a26', amiga: 'rom', psx: 'rom', snes: 'sfc', i4004: 'bin', altair8800: 'bin'
};
const startup: Partial<Record<Historical, [number, string]>> = {
  atari2600: [99000, 'Synchronizing the beam'], amiga: [1120000, 'Setting up bitplanes'],
  snes: [1020000, 'Loading tiles and scanning video'], psx: [43000, 'Projecting and shading facets'],
  pdp1: [100000, 'Starting the point display']
};
const keys = new Map([['ArrowLeft', 1], ['ArrowRight', 2], ['ArrowUp', 4], ['ArrowDown', 8],
  [' ', 16], ['z', 16], ['Enter', 32], ['s', 64]]);
const shortcuts: Partial<Record<number, string>> = { 16: ' · Z', 32: ' · Enter', 64: ' · S' };
const calculatorKeys = new Map(Object.entries({
  '*': '×', '-': '−', '/': '÷', Enter: 'ENTER ↑', Backspace: 'CLx', Escape: 'CLR', p: 'π', r: '√x'
}));

// These controls are physical state of a single board. The archive and
// debugger can mount different displays for the same worker. Keep labels
// in this tab only and release them along with the worker.
const mediaNames = new WeakMap<PanelPins, string>();
const senseSwitches = new WeakMap<PanelPins, { generation?: number; value: number }>();

export class HistoricalDisplay {
  private held = new Map<string, number>();
  private error = '';
  private request = 0;
  private audio?: AudioContext;
  private player?: AudioBufferSourceNode;
  private pins?: PanelPins;
  private running = false;
  private clock = new PanelClock();
  private picture = -1;
  private events = new AbortController();

  constructor(private root: HTMLElement, private id: Historical) {
    const { signal } = this.events;
    window.addEventListener('blur', this.release, { signal });
    document.addEventListener('visibilitychange', this.release, { signal });
  }

  dispose() {
    this.events.abort();
    this.request++;
    this.player?.stop();
    void this.audio?.close();
    this.held.clear();
    this.pins = undefined;
  }

  suspend() {
    this.release();
    this.request++;
    this.player?.stop();
  }

  private send = (word: number) => {
    if (this.id === 'altair8800' && this.pins) {
      senseSwitches.set(this.pins, { generation: this.pins.panelGeneration, value: word & 65535 });
      this.refresh();
    }
    this.root.dispatchEvent(new CustomEvent('panel-input', {
      detail: { word, start: this.id === 'hp35' || this.id === 'altair8800' }
    }));
  };

  private get mask() {
    let value = 0;
    for (const bit of this.held.values()) value |= bit;
    return value;
  }

  release = () => {
    if (!this.held.size) return;
    this.held.clear();
    this.send(0);
    this.refresh();
  };

  private setHeld(source: string, bit: number) {
    if (bit) this.held.set(source, bit);
    else if (!this.held.delete(source)) return;
    this.send(this.mask);
    this.refresh();
  }

  private key = (event: KeyboardEvent) => {
    const keyName = event.key.length === 1 ? event.key.toLowerCase() : event.key;
    const down = event.type === 'keydown';
    // A modifier or focus change while holding a direction must still release that switch.
    if (!down && !this.held.has('key' + keyName)) return;
    if (down && (event.ctrlKey || event.altKey || event.metaKey)) return;
    if (down && ['Enter', ' '].includes(keyName) && (event.target as Element).closest('button,summary,input,a')) return;
    if (this.id === 'hp35') {
      const name = calculatorKeys.get(keyName) ?? keyName;
      const key = keypad.flat().find(([label]) => name === label);
      if (!key) return;
      if (!event.repeat) this.send(key[1] + 1);
    } else {
      const bit = keys.get(keyName);
      if (!bit || !historicalPanels[this.id].controls.some(k => padBits[k] === bit)) return;
      if (!event.repeat) this.setHeld('key' + keyName, down ? bit : 0);
    }
    event.preventDefault();
    event.stopPropagation();
  };

  private pad(key: Control) {
    const bit = padBits[key];
    const down = (e: PointerEvent) => {
      if (e.button) return;
      const button = e.currentTarget as HTMLButtonElement;
      button.setPointerCapture(e.pointerId);
      button.focus({ preventScroll: true });
      this.setHeld('pad' + e.pointerId, bit);
    };
    const up = (e: PointerEvent) => this.setHeld('pad' + e.pointerId, 0);
    const click = (e: MouseEvent) => {
      if (e.detail === 0) {
        // Keyboard or assistive activation toggles a sustained press.
        const name = 'toggle' + bit;
        this.setHeld(name, this.held.has(name) ? 0 : bit);
      }
    };
    const arrow = { Left: '←', Right: '→', Up: '↑', Down: '↓', Fire: '', B: '', Cross: '', Trace: '', Start: '', Select: '' }[key];
    const title = this.id === 'atari2600' && key === 'Start' ? 'Game Reset' : key;
    return html`<button aria-pressed=${String(!!(this.mask & bit))} data-control=${key} aria-label=${key}
      title=${title + (shortcuts[bit] ?? '')}
      @pointerdown=${down} @pointerup=${up} @pointercancel=${up} @lostpointercapture=${up} @click=${click}>
      ${arrow || key}</button>`;
  }

  private async media(file?: File) {
    const current = ++this.request;
    try {
      const spec = historicalPanels[this.id];
      if (file && file.size > spec.sizeLimit) throw new Error('Expected ' + spec.media + '.');
      const bytes = file ? new Uint8Array(await file.arrayBuffer()) : null;
      if (bytes) validateMedia(this.id, bytes);
      if (current !== this.request) return;
      const ok = await new Promise<boolean>(done => {
        this.root.dispatchEvent(new CustomEvent('panel-media', { detail: { bytes, done } }));
      });
      if (current !== this.request) return;
      if (!ok) throw new Error('The board could not load this image.');
      this.error = '';
      if (this.pins && file) mediaNames.set(this.pins, file.name);
      else if (this.pins) mediaNames.delete(this.pins);
    } catch (err) {
      if (current !== this.request) return;
      this.error = err instanceof Error ? err.message : 'Could not read the file.';
    }
    this.refresh();
  }

  private tools(p: PanelPins) {
    const { media, rom, scope: note } = historicalPanels[this.id];
    const local = p.localMedia;
    const load = (event: Event) => {
      const input = event.target as HTMLInputElement;
      const file = input.files?.[0];
      input.value = '';
      if (file) void this.media(file);
    };
    const play = () => this.root.dispatchEvent(new CustomEvent('panel-toggle'));
    const name = historicalExperiments[this.id].demo + '.' + extensions[this.id];
    return html`<div class="hist-toolbar">
      <button @click=${play} class="hist-run" data-toggle>${this.running ? 'Pause' : p.peek('status') ? 'Replay' : 'Run'}</button>
      ${media ? html`
        <button class="hist-file" title=${'Load locally · ' + media}
          @click=${() => this.root.querySelector('input')?.click()}>Open ROM</button>
        <input type="file" hidden accept=".bin,.rom,.sfc,.a26" aria-label=${media} @change=${load}>
        ${local ? html`<button @click=${() => void this.media()}>Eject</button>` : nothing}` : nothing}
      ${rom ? html`<a download=${name} href=${'./assets/processors/' + this.id + '/demo.bin'}
        title=${'Download ' + name}>Demo ROM</a>` : nothing}
      <details>
        <summary>About</summary>
        <div class="hist-note">${note} ${media ? 'Local files stay in this browser. Accepts ' + media + '.' : ''}</div>
      </details>
    </div>`;
  }

  private async play(bytes: Uint8Array, samples: number) {
    try {
      const context = this.audio ??= new AudioContext();
      await context.resume();
      if (this.events.signal.aborted) return;
      this.player?.stop();
      const buffer = context.createBuffer(2, samples, sampleRate);
      for (const c of [0, 1] as const) buffer.getChannelData(c).set(pcmOutput(bytes, samples, c));
      const source = this.player = context.createBufferSource();
      source.buffer = buffer;
      source.connect(context.destination);
      source.start();
    } catch {
      this.error = 'Audio playback is unavailable in this browser.';
      this.refresh();
    }
  }

  private device(p: PanelPins, bytes: Uint8Array) {
    const id = this.id;
    const { video, controls } = historicalPanels[id];
    const buttons = p.localMedia ? controls : demoControls[id] ?? controls;
    if (video) {
      const [width, height] = video;
      const [target, label] = startup[id]!;
      const progress = Math.min(1, this.clock.cycles / target);
      return html`<div class="hist-video">
          <canvas width=${width} height=${height} aria-label=${historicalExperiments[id].label + ' video'}
            tabindex="0" @pointerdown=${(e: PointerEvent) => (e.currentTarget as HTMLElement).focus()}></canvas>
          ${progress < 1 && !p.localMedia ? html`<div class="hist-boot">
            ${p.peek('cycles') ? label : 'Ready to run'}<progress max="1" value=${progress}></progress>
          </div>` : nothing}
        </div>
        <div class="hist-pad">${buttons.map(k => this.pad(k))}</div>
        <div class="hist-hint">${p.localMedia ? mediaNames.get(p) || 'Local ROM' : hints[id]}</div>`;
    }
    switch (id) {
      case 'apollo': return pulsePanel(p, bytes);
      case 'cray1': return vectors(p, bytes);
      case 'i4004': return fibonacci(p, bytes);
      case 'ym2151': return scope(p, () => void this.play(bytes, p.peek('samples')));
      case 'pdp11': return teleprinter(p, bytes);
      case 'hp35': return calculator(p, bytes, this.send);
      case 'altair8800': {
        const switches = senseSwitches.get(p);
        return frontPanel(p, bytes, switches && switches.generation === p.panelGeneration ? switches.value : 0, this.send);
      }
    }
  }

  private refresh() {
    if (this.pins) this.paint(this.pins, this.running);
  }

  paint(p: PanelPins, running: boolean) {
    const id = this.id, bytes = p.retroPanel;
    if (!bytes) return;
    if (this.clock.sample(p.peek('cycles'), p.panelGeneration)) {
      this.picture = -1;
      this.held.clear();
      if (p.panelGeneration == null) senseSwitches.delete(p);
      this.player?.stop();
    }
    this.pins = p;
    this.running = running;
    const status = ['ready', 'passed', 'failed', 'timeout'][p.peek('status')];
    const state = status === 'passed' ? 'Verified' : status !== 'ready' ? 'Check failed'
      : running ? 'Running' : this.clock.cycles ? 'Paused' : 'Ready';
    const { label } = historicalExperiments[id];
    const counters = (p.localMedia && mediaMetrics[id]) || metrics[id];
    const blur = (event: FocusEvent) => {
      if (!this.root.contains(event.relatedTarget as Node | null)) this.release();
    };
    render(html`<style>${HISTORY_STYLE}</style>
      <section class="history-system" data-machine=${id} data-status=${status}
        aria-label=${label} @keydown=${this.key} @keyup=${this.key} @focusout=${blur}>
        <div class="hist-heading">
          <span>${instruments[id].year} · ${label}</span>
          <strong class=${running || status === 'passed' ? 'live' : ''}>${state}</strong>
        </div>
        <div class="hist-stage">${this.device(p, bytes)}</div>
        <div class="hist-stats">${counters.map(([name, signal]) =>
          html`<div data-metric=${signal}>${name}<strong>${count(p.peek(signal))}</strong></div>`)}
        </div>
        ${this.error ? html`<small class="hist-error" role="alert">${this.error}</small>` : nothing}
        ${this.tools(p)}
      </section>`, this.root);
    const canvas = this.root.querySelector('canvas');
    if (canvas && id === 'ym2151') drawScope(canvas, bytes, p.peek('samples'));
    else if (canvas) {
      if (id === 'atari2600') {
        // Other UI repaints can occur part-way through a scan. Stepping
        // and Pause may inspect the partial picture at the exact tick.
        const picture = p.peek('frames');
        if (running && this.picture === picture) return;
        this.picture = picture;
      }
      drawVideo(canvas, bytes, id === 'pdp1');
    }
  }
}
