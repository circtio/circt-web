import { accepts, bookFor, checkpointFor } from './books/catalog';
import { programView } from './books/view';
import { html, nothing, render, type TemplateResult } from 'lit-html';
import { buttonForName } from '../app/components/gameboy/lib/controls';
import { counterView } from './clocked';
import { cpuView } from './cpu/view';
import { componentView } from './component_view';
import { Inspection } from './inspection';
import { cutaway } from './cutaway';
import { parseInputs, validOptions } from './options';
import { apple2View } from './apple2/view';
import { mos6502View } from './mos6502/view';
import { riscvView } from './riscv/view';
import { Handheld } from './handheld';
import { icon } from './icons';
import { isGate, logicView, type Gate } from './logic';
import { finished, isDemo, titles, type BenchReply, type BenchRequest, type View, type Command, type Demo, type Reply, type Request, type Sample } from './protocol';
import { showShare } from './share';

declare const WIDGET_WORKER_URL: string;
declare const HAS_GAMEBOY: boolean;

const root = document.getElementById('widget')!;
const query = new URL(location.href).searchParams;
const host = query.get('host');
const preset = query.get('preset') ?? '';
const view = (query.get('view') ?? 'compact') as View;
const checkpoint = query.get('checkpoint') ?? '';
const tick = query.get('tick') ?? '';
const inputs = query.get('inputs') ?? '';
const probes = query.get('probes') ?? '';
const focusProbe = query.get('probe') ?? '';
const options = { view, preset, checkpoint, tick, inputs, probes, probe: focusProbe };
const inspect = view === 'inspect';
const exploded = view === 'cutaway';
const controlled = window.parent !== window && host && /^https?:\/\/[^/]+$/.test(host) &&
  URL.canParse(host) && new URL(host).origin === host;

function notify(data: object, transfer: Transferable[] = []) {
  if (controlled) parent.postMessage(data, host!, transfer);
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
  const book = bookFor(demo, preset);
  const opening = book && checkpointFor(book, checkpoint);
  let point = opening;
  const title = book?.title ?? titles[demo];
  root.className = demo + (book ? ' program-widget' : '');
  root.dataset.view = view;
  document.title = title + ' · CIRCT';
  const logic = demo === 'adder' || demo === 'gates';
  const combinational = logic || demo === 'alu' || demo === 'pipeline';
  const narrow = matchMedia('(max-width: 470px)');
  const split = matchMedia('(min-width: 790px)');
  const splitNarrow = matchMedia('(min-width: 790px) and (max-width: 975px)');
  let worker: Worker | undefined;
  const benches = new Map<BenchRequest['type'], Worker>();
  let tracing = false;
  let stopped = false;
  let sample: Sample | undefined;
  let history: Sample[] = [];
  let cursor = -1;
  const initialGate = (probes.split(',').at(-1) || focusProbe).split('_')[0];
  let gate: Gate = isGate(initialGate) ? initialGate : 'xor';
  let probe: string | undefined;
  let requestedInputs: { a: number; b: number; cin?: number } | undefined;
  let table = false;
  let playing = false;
  let hostVisible = !controlled;
  let onScreen = false;
  let sharing = false;
  let lastHeight = 0;
  let lastRunning = false;
  const lcd = demo === 'gameboy' ? new Handheld(send, inspect, preset) : null;
  const game = book ? null : lcd;
  const inspector: Inspection | null = inspect ? new Inspection(demo, preset, (signal, historical) => {
    if (historical) pause();
    if (demo === 'counter') cursor = historical ? inspector!.detail().ticks : -1;
    if (demo === 'adder') probe = signal;
    if (demo === 'gates' && isGate(signal.split('_')[0])) gate = signal.split('_')[0] as Gate;
    paint();
    reportInspection();
  }, {
    pause, paint, test: () => runBench({ type: 'tests', demo, preset, checkpoint: point?.id }),
    until: condition => {
      pause();
      cursor = -1;
      post({ type: 'until', ...condition });
    }
  }, options) : null;

  function reportInspection() {
    if (inspector && controlled) notify({
      type: 'circt:inspect', ...inspector.detail(), probes: inspector.selection().probes
    });
  }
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
    if (command.type !== 'release') inspector?.live(command.type === 'reset' || (command.type === 'control' && !combinational));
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
    if (finished(sample)) send(book ? { type: 'control', name: 'seek', value: 0 } : { type: 'reset' });
    inspector?.live();
    playing = true;
    cursor = -1;
    sync();
  }

  function stop() {
    if (stopped) return;
    stopped = true;
    for (const bench of benches.values()) bench.terminate();
    benches.clear();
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
        post({ type: 'open', demo, inspect: inspect || exploded, preset, checkpoint,
          tick: tick ? Number(tick) : undefined, inputs: parseInputs(demo, inputs, preset)! });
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
    inspector?.record(sample, data.history, data.stop);
    if (tracing && inspector) notify({ type: 'circt:trace', ...inspector.trace() });
    if (demo === 'counter' && inspector) history = inspector.trace().rows;
    else if (data.history) history = data.history;
    else if (demo === 'counter' && changed) {
      // Keep the previous trace drawable until a queued reset reaches Wasm.
      history = sample.ticks === 0 ? [sample] : [...history.slice(inspect ? -63 : -13), sample];
    }
    if (finished(sample)) {
      playing = false;
      lastRunning = false;
    }
    if (first) {
      root.ariaBusy = 'false';
      root.replaceChildren();
      notify({ type: 'circt:ready' });
    }
    try {
      if (game && !inspect && !exploded && !first && data.timed) game.paint(root, sample);
      else paint();
      if (first) reportHeight();
      report(data.running);
      reportInspection();
      if (data.timed) post({ type: 'presented' });
    } catch (error) { fail(String(error)); }
  }

  function controls() {
    return html`<div class="controls" role="group" aria-label="Simulation controls">
      <button class="primary" data-action="run" @click=${() => {
        if (playing) { pause(); paint(); } else { play(); root.querySelector('canvas')?.focus({ preventScroll: true }); }
      }}>${icon(playing ? 'pause' : 'play')} ${playing ? 'Pause' : sample && finished(sample) ? 'Replay' : game ? 'Play' : 'Run'}</button>
      ${book ? html`<button data-action="back" ?disabled=${!sample?.ticks}
        @click=${() => send({ type: 'control', name: 'seek', value: sample!.ticks - 1 })}>
          ${icon('back')} Back</button>` : nothing}
      <button data-action="step" ?disabled=${sample && finished(sample)}
        @click=${() => send({ type: 'step' })}>${icon('step')} ${game ? (preset === 'stop' ? '+8 dots' : 'Frame') : 'Step'}</button>
      <button data-action="reset" @click=${() => send({ type: 'reset' })}>${icon('reset')} Reset</button>
    </div>`;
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
    inspector?.pick(value + '_out');
    probe = undefined;
    paint();
    report(false);
  }

  // A suite includes the named checkpoint that is currently selected. A
  // previous worker must never publish its results into the new selection.
  function changePoint(next: NonNullable<typeof point>) {
    if (point === next) return;
    benches.get('tests')?.terminate();
    benches.delete('tests');
    inspector?.suite.clear();
    point = next;
  }

  function restore() {
    if (!opening) return;
    pause();
    changePoint(opening);
    inspector?.setCheckpoint(opening.probes, probes, focusProbe);
    post({ type: 'restore' });
  }

  function jump(id: string) {
    if (!book || !id) return;
    const selected = checkpointFor(book, id);
    if (!selected) return;
    pause();
    changePoint(selected);
    inspector?.setCheckpoint(selected.probes);
    post({ type: 'checkpoint', id });
  }

  function shareOptions() {
    const selection = inspector?.selection();
    if (!book || !point || !sample) return { view, preset, inputs, ...selection };
    const { pins, ticks } = sample;
    const edited = book.inputs.filter(({ name, value }) => pins[name] !== (point!.inputs?.[name] ?? value));
    return { view, preset, checkpoint: point.id, ...selection,
      tick: ticks === point.tick ? undefined : String(ticks),
      inputs: edited.map(({ name }) => name + '=' + pins[name]).join(',') };
  }

  function content(current: Sample): TemplateResult {
    if (book && point) return programView(book, point, current, {
      pause, restore, jump,
      change: (name, value) => send({ type: 'control', name, value })
    }, inspect);
    switch (demo) {
      case 'adder': case 'gates':
        return logicView({ compact: narrow.matches || (inspect && splitNarrow.matches), isAdder: demo === 'adder',
          pins: inspector?.detail().pins ?? current.pins, rows: history, gate, table,
          setInputs, setGate, probe: inspector?.detail().signal ?? probe,
          setProbe: value => {
            if (inspector) inspector.pick(value ?? inspector.detail().signal);
            else { probe = value; paint(); }
          } });
      case 'cpu':
        return cpuView(current, send, inspect);
      case 'register': case 'ram': case 'alu': case 'pipeline':
        return componentView(demo, current, send);
      case 'counter':
        return counterView(history, cursor, narrow.matches, edge => { pause(); cursor = edge; paint(); }, inspect);
      case 'mos6502':
        return mos6502View(current, send, inspect);
      case 'apple2':
        return apple2View(current, send, inspect);
      case 'riscv':
        return riscvView(current, send, inspect);
      case 'gameboy':
        return game!.view(current);
    }
  }

  function paint() {
    if (!sample || stopped) return;
    if (exploded) {
      render(cutaway(sample, game!.view(sample, true), playing, () => {
        if (playing) { pause(); paint(); } else play();
      }, send, paint), root);
      game!.paint(root, sample);
      return;
    }
    const drawing = inspector && !logic ? inspector.schematic(narrow.matches || splitNarrow.matches) : nothing;
    const headerControls = inspector && split.matches && !combinational;
    render(html`<article aria-label=${title}>
      <div class="simulation-view" @click=${(event: Event) => {
        const target = event.target as Element;
        const selected = target.closest('.diagram [data-signal]')?.getAttribute('data-signal');
        if (selected && inspector) { inspector.pick(selected); return; }
        const pin = target.closest<HTMLElement>('[data-watch]')?.dataset.watch;
        if (pin && inspector) {
          inspector.live();
          inspector.pick(pin);
        }
      }}>
      <header>
        <h1 class="title"><i aria-hidden="true" class=${combinational || playing ? 'live' : ''}></i>${book && headerControls ? html`<span title=${title}>${demo === 'cpu' ? 'CPU8' : demo === 'mos6502' ? '6502' : titles[demo]}</span>` : title}</h1>
        ${headerControls ? controls() : nothing}
        <div class="options">
          ${demo === 'adder' ? html`<button class="view" data-action="truth"
            @click=${() => { table = !table; paint(); }}>
              ${icon(table ? 'circuit' : 'table')}${table ? 'Circuit' : 'Truth table'}</button>` : nothing}
          <button class="share" data-action="embed" aria-label="Embed and source code" title="Embed and source code"
            @click=${() => {
              sharing = true; sync();
              showShare(demo, () => { sharing = false; sync(); }, shareOptions());
            }}>${icon('code')} <span>Embed</span></button>
        </div>
      </header>
      ${book && !headerControls ? controls() : nothing}
      ${split.matches ? drawing : nothing}
      ${content(sample)}
      ${book || combinational || headerControls ? nothing : controls()}
      ${split.matches ? nothing : drawing}
      </div>
      ${inspector?.view(narrow.matches || splitNarrow.matches, split.matches) ?? nothing}
    </article>`, root);
    inspector?.revealSelection(root);
    lcd?.paint(root, sample);
  }

  function runBench(request: BenchRequest) {
    const kind = request.type;
    if (stopped || benches.has(kind)) return;
    function finish(message?: string) {
      benches.get(kind)?.terminate();
      benches.delete(kind);
      if (!message) return;
      if (kind === 'tests') inspector?.suite.failed(message);
      notify({ type: kind === 'tests' ? 'circt:testerror' : 'circt:frameerror', message });
    }
    if (kind === 'frames' && (demo !== 'gameboy' || preset || !HAS_GAMEBOY)) {
      return finish('Select the Level 1 Game Boy demo to compare input.');
    }
    if (kind === 'tests') inspector?.suite.start();
    try {
      const bench = new Worker(new URL(WIDGET_WORKER_URL, import.meta.url), { type: 'module', name: 'CIRCT ' + kind });
      benches.set(kind, bench);
      bench.onmessage = ({ data }: MessageEvent<BenchReply>) => {
        if (data.type === 'error') return finish(data.message);
        if (data.type === 'done') return finish();
        if (data.type === 'tests') {
          const { results } = data;
          const passed = results.filter(r => r.actual === r.expected).length;
          inspector?.suite.complete(results, passed);
          finish();
          notify({ type: 'circt:testresult', results, passed, total: results.length });
          return;
        }
        const { offset, frame, ticks, neutral, right } = data;
        notify({ type: 'circt:frames', offset, frame, ticks, neutral, right }, [neutral.buffer, right.buffer]);
      };
      bench.onerror = event => finish(event.message || 'Could not start the verification worker.');
      bench.postMessage(request);
    } catch (error) { finish(String(error)); }
  }

  function external(name: string, value: unknown) {
    if (!sample || stopped || sharing) return;
    if (value === undefined) {
      if (name === 'restore') restore();
      if (name === 'frames') runBench({ type: 'frames' });
      if (name === 'tests') runBench({ type: 'tests', demo, preset, checkpoint: point?.id });
      if (name === 'back' && book && sample.ticks > 0) send({ type: 'control', name: 'seek', value: sample.ticks - 1 });
      if (name === 'trace' && inspector) {
        tracing = true;
        notify({ type: 'circt:trace', ...inspector.trace() });
      }
      if (name === 'step' && !combinational) send({ type: 'step' });
      if (name === 'reset' && !logic) send({ type: 'reset' });
      if (name === 'run') play();
      if (name === 'pause') { pause(); paint(); }
      return;
    }
    if (name.startsWith('until:') && typeof value === 'number') {
      inspector?.runUntil(name.slice(6), value);
      return;
    }
    if (name === 'probe' && typeof value === 'string') { inspector?.pick(value); return; }
    if (name === 'cursor' && typeof value === 'number') { inspector?.cursor(value); return; }
    if (book) {
      if (name === 'checkpoint' && typeof value === 'string') jump(value);
      if (typeof value !== 'number' || !Number.isSafeInteger(value)) return;
      const field = book.inputs.find(input => input.name === name);
      if (field ? accepts(field, value) : name === 'seek' && value >= 0 && value <= book.limit) {
        send({ type: 'control', name, value });
      }
      return;
    }
    if (game && typeof value === 'string') {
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
    } else if (logic && ['a', 'b', 'cin'].includes(name)) {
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
  splitNarrow.addEventListener('change', paint);
  split.addEventListener('change', paint);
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
else if (!validOptions(demo, options)) errorPanel('Invalid view, preset, inputs or probes for this circuit.');
else if (demo === 'gameboy' && !HAS_GAMEBOY && !preset) errorPanel('This build does not include Game Boy media.');
else start(demo);
