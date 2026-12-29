import { html, nothing, render, type TemplateResult } from 'lit-html';
import { buttonForName } from '../app/components/gameboy/lib/controls';
import { cpuView, counterView } from './clocked';
import { apple2View } from './apple2/view';
import { mos6502View } from './mos6502/view';
import { riscvView } from './riscv/view';
import { Handheld } from './handheld';
import { icon } from './icons';
import { isGate, logicView, type Gate } from './logic';
import { isDemo, titles, type Command, type Demo, type Reply, type Request, type Sample } from './protocol';
import { showShare } from './share';

declare const WIDGET_WORKER_URL: string;
declare const HAS_GAMEBOY: boolean;

const root = document.getElementById('widget')!;
const query = new URL(location.href).searchParams;
const host = query.get('host');
const controlled = window.parent !== window && host && /^https?:\/\/[^/]+$/.test(host) &&
  URL.canParse(host) && new URL(host).origin === host;

function notify(data: object) {
  if (controlled) parent.postMessage(data, host!);
}

function errorPanel(message: string) {
  if (root.ariaBusy === 'true') root.replaceChildren();
  root.ariaBusy = 'false';
  render(html`<div class="problem" role="alert">
    <strong>Unable to start this circuit</strong><span>${message}</span>
    <button class="primary" @click=${() => location.reload()}>Retry</button>
  </div>`, root);
}

function start(demo: Demo) {
  root.className = demo;
  document.title = titles[demo] + ' · CIRCT';
  const combinational = demo === 'adder' || demo === 'gates';
  const narrow = matchMedia('(max-width: 470px)');
  let worker: Worker | undefined;
  let stopped = false;
  let sample: Sample | undefined;
  let history: Sample[] = [];
  let cursor = -1;
  let gate: Gate = 'xor';
  let probe: string | undefined;
  let requestedInputs: { a: number; b: number; cin?: number } | undefined;
  let table = false;
  let playing = false;
  let hostVisible = !controlled;
  let onScreen = false;
  let sharing = false;
  let lastHeight = 0;
  let lastRunning = false;
  const game = demo === 'gameboy' ? new Handheld(send) : null;
  const active = () => onScreen && hostVisible && !document.hidden && !sharing;

  function post(request: Request) { worker?.postMessage(request); }

  function pause() {
    playing = false;
    if (lastRunning) {
      lastRunning = false;
      post({ type: 'run', enabled: false });
    }
    if (game) game.release();
  }

  function send(command: Command) {
    if (command.type === 'reset' || command.type === 'step' || command.type === 'control') {
      pause();
      cursor = -1;
    }
    if (command.type === 'key' && command.down && !playing) {
      post(command);
      play();
      return;
    }
    post(command);
  }

  function play() {
    if (combinational || !sample) return;
    if (sample.pins.halted) send({ type: 'reset' });
    playing = true;
    cursor = -1;
    sync();
  }

  function stop() {
    if (stopped) return;
    stopped = true;
    worker?.terminate();
    worker = undefined;
    notify({ type: 'circt:loading' });
  }

  function fail(message: string) {
    stop();
    errorPanel(message);
  }

  function sync(requested = false) {
    if (stopped) return;
    // A command in the surrounding prose may be the first interaction on
    // a small screen. Only automatic playback requires a visible frame.
    if (!worker && (active() || requested)) {
      try {
        worker = new Worker(new URL(WIDGET_WORKER_URL, import.meta.url), { type: 'module', name: 'CIRCT ' + demo });
        worker.onmessage = receive;
        worker.onerror = event => fail(event.message || 'The simulation worker did not load.');
        post({ type: 'open', demo });
      } catch (error) { fail(String(error)); }
    }
    if (!sample) return;
    const enabled = playing && active();
    if (enabled !== lastRunning) {
      lastRunning = enabled;
      post({ type: 'run', enabled });
    }
    if (!active() && game) game.release();
    paint();
  }

  function receive({ data }: MessageEvent<Reply>) {
    if (stopped) return;
    if (data.type === 'error') return fail(data.message);
    const first = !sample;
    const changed = sample?.ticks !== data.sample.ticks;
    sample = data.sample;
    if (data.history) history = data.history;
    else if (demo === 'counter' && changed) {
      // Keep the previous trace drawable until a queued reset reaches Wasm.
      history = sample.ticks === 0 ? [sample] : [...history.slice(-13), sample];
    }
    if (sample.pins.halted) {
      playing = false;
      lastRunning = false;
    }
    if (first) {
      root.ariaBusy = 'false';
      root.replaceChildren();
      notify({ type: 'circt:ready' });
    }
    try {
      if (game && !first && data.timed) game.paint(root, sample);
      else paint();
      if (first) reportHeight();
      report(data.running);
      if (data.timed) post({ type: 'presented' });
    } catch (error) { fail(String(error)); }
  }

  function controls() {
    return html`<footer class="controls">
      <button class="primary" data-action="run" @click=${() => {
        if (playing) { pause(); paint(); } else { play(); root.querySelector('canvas')?.focus({ preventScroll: true }); }
      }}>${icon(playing ? 'pause' : 'play')} ${playing ? 'Pause' : sample?.pins.halted ? 'Replay' : game ? 'Play' : 'Run'}</button>
      <button data-action="step" ?disabled=${!!sample?.pins.halted}
        @click=${() => send({ type: 'step' })}>${icon('step')} ${game ? 'Frame' : 'Step'}</button>
      <button data-action="reset" @click=${() => send({ type: 'reset' })}>${icon('reset')} Reset</button>
    </footer>`;
  }

  function report(running: boolean) {
    if (!sample) return;
    notify({ type: 'circt:sample', pins: sample.pins, ticks: sample.ticks, running,
      ...(demo === 'gates' ? { gate } : {}) });
  }

  function setInputs(a: number, b: number, cin?: number) {
    // Several host controls can arrive before the worker answers the first.
    requestedInputs = { a, b, cin };
    send({ type: 'inputs', ...requestedInputs });
  }

  function setGate(value: Gate) {
    gate = value;
    probe = undefined;
    paint();
    report(false);
  }

  function content(current: Sample): TemplateResult {
    switch (demo) {
      case 'adder': case 'gates':
        return logicView({ compact: narrow.matches, isAdder: demo === 'adder', pins: current.pins, rows: history, gate, table,
          setInputs, setGate, probe, setProbe: value => { probe = value; paint(); } });
      case 'cpu':
        return cpuView(current, (lhs, rhs) => send({ type: 'reset', lhs, rhs }));
      case 'counter':
        return counterView(history, cursor, narrow.matches, edge => { pause(); cursor = edge; paint(); });
      case 'mos6502':
        return mos6502View(current, send);
      case 'apple2':
        return apple2View(current, send);
      case 'riscv':
        return riscvView(current, send);
      case 'gameboy':
        return game!.view();
    }
  }

  function paint() {
    if (!sample || stopped) return;
    render(html`<article aria-label=${titles[demo]}>
      <header>
        <div class="title"><i aria-hidden="true" class=${combinational || playing ? 'live' : ''}></i>${titles[demo]}</div>
        <div class="options">
          ${demo === 'adder' ? html`<button class="view" data-action="truth"
            @click=${() => { table = !table; paint(); }}>
              ${icon(table ? 'circuit' : 'table')}${table ? 'Circuit' : 'Truth table'}</button>` : nothing}
          <button class="share" data-action="embed" aria-label="Embed and source code" title="Embed and source code"
            @click=${() => {
              sharing = true; sync();
              showShare(demo, () => { sharing = false; sync(); });
            }}>${icon('code')} <span>Embed</span></button>
        </div>
      </header>
      ${content(sample)}
      ${combinational ? nothing : controls()}
    </article>`, root);
    game?.paint(root, sample);
  }

  function external(name: string, value: unknown) {
    if (!sample || stopped || sharing) return;
    if (value === undefined) {
      if (name === 'step' && !combinational) send({ type: 'step' });
      if (name === 'reset' && !combinational) send({ type: 'reset' });
      if (name === 'run') play();
      if (name === 'pause') { pause(); paint(); }
      return;
    }
    if (game) {
      if (name === 'scene' && (value === 'level1' || value === 'menu' || value === 'title')) {
        game.loadScene(value);
      }
      if (name === 'tap' && typeof value === 'string' && buttonForName(value)) {
        const bit = buttonForName(value);
        send({ type: 'key', source: 'tap', bit, down: true });
        send({ type: 'key', source: 'tap', bit, down: false });
      }
      return;
    }
    if (demo === 'gates' && name === 'gate') {
      if (isGate(value)) setGate(value);
      return;
    }
    if (typeof value !== 'number' || !Number.isFinite(value)) return;
    if (demo === 'cpu' && (name === 'lhs' || name === 'rhs')) {
      send({ type: 'reset', [name]: value });
    } else if (combinational && ['a', 'b', 'cin'].includes(name)) {
      const pins = { ...(requestedInputs ?? sample.pins), [name]: value ? 1 : 0 };
      setInputs(pins.a, pins.b, pins.cin);
    } else if (/^[a-zA-Z0-9_-]{1,40}$/.test(name)) {
      send({ type: 'control', name, value });
    }
  }

  window.addEventListener('message', event => {
    if (!controlled || event.source !== parent || event.origin !== host) return;
    if (event.data?.type === 'circt:visibility' && typeof event.data.visible === 'boolean') {
      hostVisible = event.data.visible;
      sync(event.data.requested === true);
    }
    if (event.data?.type === 'circt:command' && typeof event.data.name === 'string') {
      external(event.data.name, event.data.value);
    }
  });
  function reportHeight() {
    // Keep the host's reserved space while loading. Publishing the spinner's
    // height can briefly scroll a second widget into view and start its Wasm.
    if (root.ariaBusy === 'true') return;
    const height = Math.ceil(root.getBoundingClientRect().height);
    if (height !== lastHeight && height >= 100) {
      notify({ type: 'circt:height', height });
      lastHeight = height;
    }
  }
  new ResizeObserver(reportHeight).observe(root);
  new IntersectionObserver(entries => {
    onScreen = entries[entries.length - 1].isIntersecting;
    sync();
  }).observe(root);
  narrow.addEventListener('change', paint);
  document.addEventListener('visibilitychange', () => sync());
  if (game) {
    window.addEventListener('blur', () => game.release());
    window.addEventListener('keydown', e => game.keyboard(e));
    window.addEventListener('keyup', e => game.keyboard(e));
  }
  window.addEventListener('pagehide', stop);
  window.addEventListener('pageshow', event => { if (event.persisted) location.reload(); });
  notify({ type: 'circt:listening' });
}

const demo = query.get('demo') ?? 'adder';
if (!isDemo(demo)) errorPanel('Unknown demo. Check the name in the embed code.');
else if (demo === 'gameboy' && !HAS_GAMEBOY) errorPanel('This build does not include Game Boy media.');
else start(demo);
