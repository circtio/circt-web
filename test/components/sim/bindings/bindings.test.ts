import test from 'node:test';
import assert from 'node:assert/strict';

import { bindSimBindings } from '../../../../app/components/sim/bindings/bindings';

function makeTarget(extra: Record<string, unknown> = {}) {
  return Object.assign(new EventTarget(), extra);
}

test('bindSimBindings starts run loop and supports teardown', () => {
  const calls: Array<[string, ...unknown[]]> = [];
  const dom = {
    initBtn: makeTarget(),
    resetBtn: makeTarget(),
    stepBtn: makeTarget(),
    runBtn: makeTarget(),
    pauseBtn: makeTarget(),
    traceStartBtn: makeTarget(),
    traceStopBtn: makeTarget(),
    traceClearBtn: makeTarget(),
    downloadVcdBtn: makeTarget(),
    addWatchBtn: makeTarget(),
    watchList: makeTarget(),
    addBpBtn: makeTarget(),
    clearBpBtn: makeTarget(),
    bpList: makeTarget(),
    watchSignal: { value: '' },
    bpSignal: { value: '' },
    bpValue: { value: '' }
  };

  const state = {
    running: false,
    activeTab: 'ioTab'
  };

  const runtime = {
    sim: {},
    parser: { reset: () => {} }
  };
  const runFrame = () => calls.push(['frame']);

  const teardown = bindSimBindings({
    dom,
    state,
    runtime,
    scheduleAnimationFrame: (cb: () => void) => calls.push(['raf', cb]),
    sim: {
      initializeSimulator: () => {},
      initializeTrace: () => {},
      refreshStatus: () => calls.push(['refreshStatus']),
      step: () => {},
      runFrame,
      drainTrace: () => {}
    },
    apple2: {
      isUiEnabled: () => false,
      performResetSequence: () => {},
      refreshScreen: () => {},
      refreshDebug: () => {},
      refreshMemoryView: () => {},
      updateSpeakerAudio: () => {}
    },
    components: {
      isTabActive: () => false,
      refreshActiveTab: () => {}
    },
    watch: {
      refreshTable: () => {},
      addSignal: () => {},
      removeSignal: () => {},
      addBreakpoint: () => {},
      clearBreakpoints: () => {},
      removeBreakpoint: () => {}
    },
    store: {
      setRunningState: (value: boolean) => {
      state.running = value;
      calls.push(['setRunningState', value]);
    },
      setCycleState: () => {},
      setUiCyclesPendingState: () => {}
    },
    log: () => {}
  });

  dom.runBtn.dispatchEvent(new Event('click'));
  assert.deepEqual(calls.map(call => call[0]), ['setRunningState', 'refreshStatus', 'raf']);
  assert.deepEqual(calls[0], ['setRunningState', true]);
  const next = calls[2][1];
  assert(typeof next === 'function');
  next();
  assert.deepEqual(calls[3], ['frame']);

  calls.length = 0;
  teardown();
  state.running = false;
  dom.runBtn.dispatchEvent(new Event('click'));
  assert.deepEqual(calls, []);
});

test('reset clears recent activity and preserves current trace enabled state', () => {
  const calls: Array<[string, ...unknown[]]> = [];
  const dom = {
    initBtn: makeTarget(),
    resetBtn: makeTarget(),
    stepBtn: makeTarget(),
    runBtn: makeTarget(),
    pauseBtn: makeTarget(),
    traceStartBtn: makeTarget(),
    traceStopBtn: makeTarget(),
    traceClearBtn: makeTarget(),
    downloadVcdBtn: makeTarget(),
    addWatchBtn: makeTarget(),
    watchList: makeTarget(),
    addBpBtn: makeTarget(),
    clearBpBtn: makeTarget(),
    bpList: makeTarget(),
    watchSignal: { value: '' },
    bpSignal: { value: '' },
    bpValue: { value: '' }
  };
  const runtime = {
    sim: {
      trace_enabled: () => true,
      reset: () => calls.push(['sim.reset'])
    },
    overview: { resetActivity: () => calls.push(['resetActivity']) },
    parser: { reset: () => {} }
  };

  const teardown = bindSimBindings({
    dom,
    state: { running: false, activeTab: 'ioTab' },
    runtime,
    sim: {
      initializeSimulator: () => {},
      initializeTrace: (options: { enabled: boolean }) => calls.push(['initializeTrace', options]),
      refreshStatus: () => {},
      step: () => {},
      runFrame: () => {},
      drainTrace: () => {}
    },
    apple2: {
      isUiEnabled: () => false,
      performResetSequence: () => {},
      refreshScreen: () => {},
      refreshDebug: () => {},
      refreshMemoryView: () => {},
      updateSpeakerAudio: () => {}
    },
    components: {
      isTabActive: () => false,
      refreshActiveTab: () => {}
    },
    watch: {
      refreshTable: () => {},
      addSignal: () => {},
      removeSignal: () => {},
      addBreakpoint: () => {},
      clearBreakpoints: () => {},
      removeBreakpoint: () => {}
    },
    store: {
      setRunningState: () => {},
      setCycleState: () => {},
      setUiCyclesPendingState: () => {}
    },
    log: () => {}
  });

  dom.resetBtn.dispatchEvent(new Event('click'));
  teardown();

  assert.deepEqual(calls, [
    ['sim.reset'],
    ['resetActivity'],
    ['initializeTrace', { enabled: true }]
  ]);
});

test('a timed replay publishes Running once without repainting an intermediate paused reset', async () => {
  const dom = { runBtn: makeTarget(), resetBtn: makeTarget() };
  const state = { running: false, cycle: 1672 };
  const statuses: boolean[] = [], deferred: boolean[] = [];
  const runtime = {
    sim: { finished: 'passed', boardHz: 750000, advance() {}, reset() {} },
    overview: { resetActivity: (defer = false) => deferred.push(defer) }
  };
  const teardown = bindSimBindings({
    dom, state, runtime, scheduleAnimationFrame() {},
    sim: { initializeTrace() {}, refreshStatus() { statuses.push(state.running); }, runFrame() {} },
    apple2: { isUiEnabled: () => false, refreshScreen() {}, refreshDebug() {}, refreshMemoryView() {}, updateSpeakerAudio() {} },
    components: { isTabActive: () => false },
    watch: { refreshTable() {} },
    store: {
      setRunningState: (v: boolean) => { state.running = v; },
      setCycleState: (v: number) => { state.cycle = v; },
      setUiCyclesPendingState() {}
    },
    log() {}
  });
  dom.runBtn.dispatchEvent(new Event('click'));
  await new Promise(resolve => setTimeout(resolve, 0));
  dom.resetBtn.dispatchEvent(new Event('click'));
  await new Promise(resolve => setTimeout(resolve, 0));
  teardown();
  assert.deepEqual(statuses, [true, false]);
  assert.deepEqual(deferred, [true, false]);
  assert.deepEqual(state, { running: false, cycle: 0 });
});

test('a later toolbar Reset supersedes a pending Replay or Step on a finished board', async () => {
  for (const [action, hasInputs] of [
    ['runBtn', false], ['runBtn', true], ['stepBtn', false], ['stepBtn', true]
  ] as const) {
    const toggle = { inert: false };
    const panel = {
      inert: false,
      querySelector: (selector: string) => selector === '[data-toggle]' ? toggle : hasInputs ? {} : null
    };
    const lock = hasInputs ? panel : toggle;
    const dom = {
      resetBtn: makeTarget(), runBtn: makeTarget(), stepBtn: makeTarget(),
      processorDisplay: makeTarget({ querySelector: () => panel })
    };
    const state = { running: false, cycle: 1672 };
    const first = Promise.withResolvers<void>(), second = Promise.withResolvers<void>();
    let resets = 0, completions = 0, advances = 0;
    const reset = () => (++resets === 1 ? first : second).promise;
    const teardown = bindSimBindings({
      dom, state,
      runtime: { sim: { finished: 'passed', boardHz: 750000, advance() {}, reset } },
      scheduleAnimationFrame: () => advances++,
      sim: { initializeTrace: () => completions++, refreshStatus() {}, step: () => advances++ },
      apple2: {
        isUiEnabled: () => action === 'runBtn',
        async performResetSequence() {
          state.running = false;
          await reset();
          state.cycle = 0;
        },
        refreshScreen() {}, refreshDebug() {},
        refreshMemoryView() {}, updateSpeakerAudio() {}
      },
      components: { isTabActive: () => false },
      watch: { refreshTable() {} },
      store: {
        setRunningState: (value: boolean) => { state.running = value; },
        setCycleState: (value: number) => { state.cycle = value; },
        setUiCyclesPendingState() {}
      },
      log() {}
    });
    dom[action].dispatchEvent(new Event('click'));
    dom.resetBtn.dispatchEvent(new Event('click'));
    assert.equal(resets, 2);
    assert.equal(lock.inert, true);
    assert.equal(hasInputs ? toggle.inert : panel.inert, false);
    first.resolve();
    await new Promise(resolve => setTimeout(resolve, 0));
    assert.equal(lock.inert, true);
    assert.equal(hasInputs ? toggle.inert : panel.inert, false);
    second.resolve();
    await new Promise(resolve => setTimeout(resolve, 0));
    teardown();
    assert.equal(panel.inert, false);
    assert.equal(toggle.inert, false);
    assert.equal(completions, 1);
    assert.equal(advances, 0);
    assert.deepEqual(state, { running: false, cycle: 0 });
  }
});

test('changing trace mode redraws only an open schematic, even while paused', () => {
  let enabled = false;
  const modes: boolean[] = [];
  const state = { running: false, activeTab: 'componentGraphTab' };
  const dom = { traceStartBtn: makeTarget(), traceStopBtn: makeTarget() };
  const teardown = bindSimBindings({
    dom,
    state,
    runtime: { sim: {
      trace_start() { enabled = true; },
      trace_capture() {},
      trace_stop() { enabled = false; }
    } },
    sim: { drainTrace() {}, refreshStatus() {} },
    components: { refreshActiveTab: () => modes.push(enabled) }
  });
  dom.traceStartBtn.dispatchEvent(new Event('click'));
  dom.traceStopBtn.dispatchEvent(new Event('click'));
  state.activeTab = 'ioTab';
  dom.traceStartBtn.dispatchEvent(new Event('click'));
  dom.traceStopBtn.dispatchEvent(new Event('click'));
  teardown();
  assert.deepEqual(modes, [true, false]);
});
