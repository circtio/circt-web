import test from 'node:test';
import assert from 'node:assert/strict';

import { createSimLoopRunnerService } from '../../../../app/components/sim/services/loop_runner_service';
import { setRunSpeed } from '../../../../app/components/sim/services/speed';

function createHarness({
  runBatch = '10',
  uiUpdateCycles = '10',
  nowSequence = null,
  clock = Date.now,
  ioEnabled = true,
  stopAt = null,
  traceEnabled = false
}: {
  runBatch?: string | number;
  uiUpdateCycles?: string | number;
  nowSequence?: number[] | null;
  clock?: () => number;
  ioEnabled?: boolean;
  stopAt?: number | null;
  traceEnabled?: boolean;
} = {}) {
  const calls: string[] = [];
  const runCalls: number[] = [];
  const frames: Array<() => void> = [];
  const dom = {
    stepTicks: { value: '1' },
    runBatch: { value: String(runBatch) },
    uiUpdateCycles: { value: String(uiUpdateCycles) }
  };
  const state = {
    running: true,
    cycle: 0,
    uiCyclesPending: 0,
    activeTab: 'ioTab',
    breakpoints: stopAt != null ? [{ name: 'debug_pc', value: 0x100n }] : [],
    apple2: {
      keyQueue: [],
      lastCpuResult: null,
      lastSpeakerToggles: 0,
      ioConfig: {}
    }
  };
  const runtime = {
    sim: {
      runner_run_cycles: (cycles: number) => {
        runCalls.push(cycles);
        return {
          key_cleared: false,
          speaker_toggles: 0,
          cycles_run: cycles
        };
      },
      trace_enabled: () => traceEnabled,
      trace_capture: () => {}
    },
    throughput: {
      cyclesPerSecond: 0,
      lastSampleTimeMs: null,
      lastSampleCycle: 0
    }
  };

  const nowValues = Array.isArray(nowSequence) ? nowSequence.slice() : null;
  const nowMs = () => {
    if (!nowValues || nowValues.length === 0) {
      return clock();
    }
    if (nowValues.length === 1) {
      return nowValues[0];
    }
    return nowValues.shift();
  };

  const controller = createSimLoopRunnerService({
    dom,
    state,
    runtime,
    isApple2UiEnabled: () => ioEnabled,
    refreshStatus: () => calls.push('refreshStatus'),
    updateApple2SpeakerAudio: () => calls.push('updateApple2SpeakerAudio'),
    setCycleState: (v: number) => {
      state.cycle = v;
      calls.push(`setCycle:${v}`);
    },
    setUiCyclesPendingState: (v: number) => {
      state.uiCyclesPending = v;
      calls.push(`setPending:${v}`);
    },
    setRunningState: (v: boolean) => {
      state.running = v;
      calls.push(`setRunning:${v}`);
    },
    selectedClock: () => null,
    checkBreakpoints: () => stopAt === state.cycle ? { signal: 'debug_pc', value: 0x100n } : null,
    formatValue: (value: unknown) => String(value),
    log: (message: unknown) => calls.push(`log:${message}`),
    drainTrace: () => calls.push('drainTrace'),
    refreshWatchTable: () => calls.push('refreshWatchTable'),
    refreshApple2Screen: () => calls.push('refreshApple2Screen'),
    refreshApple2Debug: () => calls.push('refreshApple2Debug'),
    refreshMemoryView: () => calls.push('refreshMemoryView'),
    isComponentTabActive: () => state.activeTab === 'componentGraphTab',
    refreshActiveComponentTab: () => calls.push('refreshActiveComponentTab'),
    requestFrame: (next: () => void) => { calls.push('requestFrame'); frames.push(next); },
    nowMs
  });

  return { controller, dom, state, runtime, calls, runCalls, frames };
}

test('runFrame skips follower refresh work while trace is disabled', () => {
  let now = 0;
  const { controller, state, calls, runCalls } = createHarness({
    clock: () => now,
    runBatch: '7',
    uiUpdateCycles: '14'
  });

  controller.runFrame();
  assert.deepEqual(runCalls, [7]);
  assert.equal(state.cycle, 7);
  assert.equal(state.uiCyclesPending, 7);
  assert.equal(calls.includes('refreshWatchTable'), false);
  assert.equal(calls.includes('refreshApple2Screen'), false);

  now = 17;
  controller.runFrame();
  assert.deepEqual(runCalls, [7, 7]);
  assert.equal(state.cycle, 14);
  assert.equal(state.uiCyclesPending, 14);
  assert.equal(calls.includes('drainTrace'), false);
  assert.equal(calls.includes('refreshWatchTable'), false);
  assert.equal(calls.includes('refreshApple2Screen'), false);
  assert.equal(calls.includes('refreshApple2Debug'), false);
});

test('runFrame refreshes follower views when trace is enabled', () => {
  let now = 0;
  const { controller, state, calls, runCalls } = createHarness({
    clock: () => now,
    runBatch: '7',
    uiUpdateCycles: '14',
    traceEnabled: true
  });

  controller.runFrame();
  now = 17;
  controller.runFrame();

  assert.deepEqual(runCalls, [7, 7]);
  assert.equal(state.cycle, 14);
  assert.equal(state.uiCyclesPending, 0);
  assert.equal(calls.includes('drainTrace'), true);
  assert.equal(calls.includes('refreshWatchTable'), true);
  assert.equal(calls.includes('refreshApple2Screen'), true);
  assert.equal(calls.includes('refreshApple2Debug'), true);
});

test('runFrame re-reads cycles/frame from DOM each frame', () => {
  const { controller, dom, runCalls } = createHarness({
    runBatch: '5',
    uiUpdateCycles: '1000'
  });

  controller.runFrame();
  dom.runBatch.value = '9';
  controller.runFrame();

  assert.deepEqual(runCalls, [5, 9]);
});

test('direct Apple II clock serializes queued keys and waits for the guest strobe', () => {
  const { controller, runtime, state, calls } = createHarness();
  state.apple2.ioConfig = { keyboard: { mode: 'apple2_special' } };
  let data = 1, clk = 1, ticks = 0, clear = false;
  const samples: { inputSent?: boolean; key_cleared?: boolean }[] = [];
  const bits: number[] = [];
  Object.assign(runtime, { overview: { sample: (_cycle: number, result: object) => samples.push(result) } });
  Object.assign(runtime.sim, {
    has_signal: (name: string) => ['ps2_clk', 'ps2_data', 'k', 'read_key'].includes(name),
    poke(name: string, value: number) {
      if (name === 'ps2_data') data = value;
      if (name === 'ps2_clk') {
        if (clk && !value) bits.push(data);
        clk = value;
      }
    },
    runner_run_cycles(count: number) {
      ticks += count;
      return { cycles_run: count, key_cleared: clear, speaker_toggles: 0, text_dirty: false };
    }
  });
  controller.queueApple2Key('a');
  controller.queueApple2Key('?');
  controller.queueApple2Key('b');
  assert.ok(calls.some(message => message.includes('keyboard ROM')));
  controller.runApple2Cycles(12);
  assert.ok(!samples[0].inputSent);
  controller.runApple2Cycles(10);
  assert.equal(samples[1].inputSent, true);
  // Set 2 A (0x1c), low bit first, odd parity, start and stop framing.
  assert.deepEqual(bits, [0, 0, 0, 1, 1, 1, 0, 0, 0, 0, 1]);
  controller.runApple2Cycles(500);
  assert.equal(bits.length, 11);
  assert.deepEqual(state.apple2.keyQueue, [66]);
  clear = true;
  controller.runApple2Cycles(1);
  assert.equal(samples[3].key_cleared, true);
  clear = false;
  controller.runApple2Cycles(22);
  assert.equal(bits.length, 22);
  assert.deepEqual(state.apple2.keyQueue, []);
  assert.equal(ticks, 545);
  assert.equal(state.cycle, ticks);
});

test('Apple II video ownership does not fabricate a keyboard acknowledgement on Verilator', () => {
  const { controller, runtime, state } = createHarness();
  state.apple2.ioConfig = { keyboard: { mode: 'apple2_special' } };
  const samples: { inputSent?: boolean; key_cleared?: boolean }[] = [];
  Object.assign(runtime, { overview: { sample: (_cycle: number, result: object) => samples.push(result) } });
  Object.assign(runtime.sim, {
    has_signal: (name: string) => ['ps2_clk', 'ps2_data', 'ram_addr'].includes(name),
    poke() {},
    peek: () => 0x0400
  });
  controller.queueApple2Key('A');
  controller.queueApple2Key('B');
  controller.runApple2Cycles(22);
  controller.runApple2Cycles(64);
  assert.deepEqual(state.apple2.keyQueue, [66]);
  controller.runApple2Cycles(23);
  assert.equal(samples.filter(sample => sample.inputSent).length, 2);
  assert.ok(samples.every(sample => !sample.key_cleared));
  assert.deepEqual(state.apple2.keyQueue, []);
});

test('Slow clocks generic IR one tick at a time and Step always uses its configured size', async () => {
  let now = 0;
  const { controller, runtime, state, dom, frames, runCalls } = createHarness({
    ioEnabled: false, clock: () => now
  });
  const samples: number[] = [];
  Object.assign(runtime, { overview: { sample: (cycle: number) => samples.push(cycle) } });
  Object.assign(runtime.sim, { run_ticks: (ticks: number) => runCalls.push(ticks) });
  setRunSpeed(runtime, 'slow');
  controller.runFrame();
  now = 100;
  frames.shift()!();
  assert.equal(state.cycle, 1);
  now = 125;
  frames.shift()!();
  assert.equal(state.cycle, 2);
  assert.equal(runtime.throughput.cyclesPerSecond, 8);
  dom.stepTicks.value = '19';
  await controller.stepSimulation();
  frames.shift()!();
  assert.equal(state.running, false);
  assert.equal(state.cycle, 21);
  assert.deepEqual(samples, [1, 2, 21]);
  assert.deepEqual(runCalls, [1, 1, 19]);
  assert.equal(dom.runBatch.value, '10');
});

test('a running schematic receives untraced samples even below the configured UI interval', () => {
  let now = 0;
  const { controller, state, calls } = createHarness({ uiUpdateCycles: 20000, clock: () => now });
  state.activeTab = 'componentGraphTab';
  controller.runFrame();
  now = 20;
  controller.runFrame();
  now = 100;
  controller.runFrame();
  assert.equal(calls.filter(name => name === 'refreshActiveComponentTab').length, 2);
});

test('timed hardware samples every reply but batches the closed debug panel until it is opened', async () => {
  let now = 0;
  const { controller, runtime, state, calls, frames } = createHarness({ clock: () => now });
  const pending: Array<() => void> = [];
  const samples: number[] = [];
  const overview = { detailsOpen: false, sample: (cycle: number) => samples.push(cycle) };
  Object.assign(runtime, { overview });
  Object.assign(runtime.sim, { boardHz: 50000000,
    advance: ({ count }: { count: number }) => new Promise(resolve => pending.push(() => resolve({ cycles_run: count }))) });
  setRunSpeed(runtime, 'max');
  controller.runFrame();
  for (const t of [0, 17, 33, 101, 118]) {
    now = t;
    if (now === 118) overview.detailsOpen = true;
    pending.shift()!();
    await new Promise(resolve => setTimeout(resolve, 0));
    while (frames.length) frames.shift()!();
  }
  state.running = false;
  assert.deepEqual(samples, [10, 20, 30, 40, 50]);
  assert.equal(calls.filter(c => c === 'refreshStatus').length, 3);
  assert.equal(calls.filter(c => c === 'refreshWatchTable').length, 3);
});

test('Slow publishes each accepted worker result once and switches back to Normal without a reset', async () => {
  let now = 0;
  const { controller, state, runtime, frames, calls } = createHarness({ clock: () => now });
  const samples: number[] = [];
  Object.assign(runtime, { overview: { sample: (cycle: number) => samples.push(cycle) } });
  Object.assign(runtime.sim, { advance: async ({ count }: { count: number }) => ({ cycles_run: count }) });
  setRunSpeed(runtime, 'slow');
  controller.runFrame();
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.deepEqual(samples, [1]);
  now = 100;
  for (const draw of frames.splice(0)) draw();
  assert.equal(state.cycle, 1);
  assert.ok(calls.includes('refreshApple2Screen'));
  now = 125;
  frames.shift()!();
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.deepEqual(samples, [1, 2]);
  setRunSpeed(runtime, 'normal');
  now = 130;
  for (const draw of frames.splice(0)) draw();
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.deepEqual(samples, [1, 2, 12]);
  assert.equal(state.running, true);
});

test('keyboard activity indicates accepted UART and mapped writes, once per input', () => {
  const { controller, state, runtime } = createHarness();
  let events = 0;
  Object.assign(runtime, { overview: { sentInput: () => { events++; } } });
  Object.assign(state.apple2.ioConfig, { keyboard: { mode: 'uart' } });
  Object.assign(runtime.sim, { runner_riscv_uart_receive_bytes: () => false });
  controller.queueApple2Key('a');
  assert.equal(events, 0);
  Object.assign(runtime.sim, { runner_riscv_uart_receive_bytes: () => true });
  controller.queueApple2Key('a');
  assert.equal(events, 1);
  Object.assign(state.apple2.ioConfig, { keyboard: { mode: 'memory_mapped', dataAddr: 0, strobeAddr: 1 } });
  Object.assign(runtime.sim, { memory_write_byte: () => true });
  controller.queueApple2Key('a');
  assert.equal(events, 2);
  Object.assign(runtime.sim, { queueInput: () => {} });
  controller.queueApple2Key('a');
  assert.equal(events, 3);
});

test('DOS on the PS/2 board sends unmodified ASCII to the worker keyboard', () => {
  const { controller, state, runtime } = createHarness();
  Object.assign(state.apple2.ioConfig, { keyboard: { mode: 'ps2' } });
  const keys: number[] = [];
  Object.assign(runtime.sim, { queueInput: (key: number) => keys.push(key) });
  for (const key of 'vEr\n') controller.queueApple2Key(key);
  assert.deepEqual(keys, [118, 69, 114, 13]);
});

test('a board with audio disabled still reports its speaker transitions without driving Apple II audio', () => {
  const { controller, calls, state, runtime } = createHarness();
  Object.assign(state.apple2.ioConfig, { sound: { enabled: false } });
  runtime.sim.runner_run_cycles = cycles => ({ cycles_run: cycles, key_cleared: false, speaker_toggles: 4 });
  controller.runApple2Cycles(100);
  assert.equal(state.apple2.lastSpeakerToggles, 4);
  assert.ok(!calls.includes('updateApple2SpeakerAudio'));
  Object.assign(state.apple2.ioConfig, { sound: { enabled: true } });
  controller.runApple2Cycles(100);
  assert.ok(calls.includes('updateApple2SpeakerAudio'));
});

test('runFrame updates cycles-per-second sampling', () => {
  const { controller, runtime } = createHarness({
    runBatch: '20',
    uiUpdateCycles: '1000',
    nowSequence: [0, 100]
  });

  controller.resetThroughputSampling();
  controller.runFrame();

  assert.equal(Math.round(runtime.throughput.cyclesPerSecond), 200);
});

test('long runner steps yield between batches and stop if the simulator is replaced', async () => {
  const { controller, dom, runtime, runCalls } = createHarness();
  dom.stepTicks.value = '3000000';
  const task = controller.stepSimulation();
  assert.ok(runCalls.length > 0 && runCalls[0] < 3000000);
  const count = runCalls.length;
  runtime.sim = { ...runtime.sim };
  await task;
  assert.equal(runCalls.length, count);
});

test('runner steps commit the requested tick count exactly once', async () => {
  const { controller, dom, state, runCalls, calls } = createHarness();
  dom.stepTicks.value = '20001';
  await controller.stepSimulation();
  assert.equal(runCalls.reduce((sum, n) => sum + n, 0), 20001);
  assert.equal(state.cycle, 20001);
  assert.equal(calls.filter(name => name === 'refreshStatus').length, 1);
});

test('Game Boy Normal limits long calls, clocks the joypad and refreshes I/O without tracing', () => {
  const { runtime, controller, runCalls, calls, state } = createHarness({
    runBatch: 20000,
    uiUpdateCycles: 128,
    traceEnabled: false,
    nowSequence: [0, 0, 24, 25]
  });
  setRunSpeed(runtime, 'normal'); // paced LCD worker
  const advanced: number[] = [];
  const gameboy = { slice: 128, pad: { advance: (dots: number) => advanced.push(dots) } };
  Object.assign(runtime, { gameboy });
  controller.runFrame();
  assert.deepEqual(runCalls, [128]);
  assert.equal(state.cycle, 128);
  assert.equal(gameboy.slice, 64);
  assert.deepEqual(advanced, runCalls);
  assert.ok(calls.includes('refreshApple2Screen'));
  assert.ok(calls.includes('requestFrame'));
});

test('Game Boy batches status updates independently of the next clock slice', () => {
  const { controller, runtime, calls, runCalls } = createHarness({
    runBatch: 2048, uiUpdateCycles: 20000, nowSequence: [10, 20, 20, 30, 40, 40]
  });
  Object.assign(runtime, { gameboy: { slice: 128, pad: { advance: () => {} } } });
  controller.runFrame();
  controller.runFrame();
  assert.equal(runCalls.length, 2);
  assert.equal(calls.filter(call => call === 'refreshStatus').length, 1);
});

test('Game Boy observes breakpoints inside a clock batch and stops on the matching dot', () => {
  const { controller, runtime, calls, runCalls, state } = createHarness({ stopAt: 3 });
  Object.assign(runtime, { gameboy: { slice: 128, pad: { advance: () => {} } } });
  controller.runFrame();
  assert.equal(state.cycle, 3);
  assert.equal(state.running, false);
  assert.deepEqual(runCalls, [1, 1, 1]);
  assert.equal(calls.includes('requestFrame'), false);
  assert.ok(calls.some(call => call.includes('Breakpoint hit at cycle 3: debug_pc=')));
});

test('a live Game Boy step pauses before yielding and ignores the old clock callback', async () => {
  const { controller, dom, runtime, state } = createHarness();
  Object.assign(runtime, { gameboy: { slice: 128, pad: { advance: () => {} } } });
  dom.stepTicks.value = '1024';
  const stepping = controller.stepSimulation();
  controller.runFrame();
  await stepping;
  assert.equal(state.cycle, 1024);
  assert.equal(state.running, false);
});

test('a restart at the same dot cancels any step in progress and can resume the board', async () => {
  const { controller, dom, runtime, state } = createHarness();
  const gameboy = { generation: 2, slice: 128, pad: { advance: () => {} } };
  Object.assign(runtime, { gameboy });
  const runBtn = { disabled: false };
  Object.assign(dom, { runBtn });
  state.running = false;
  dom.stepTicks.value = '1024';
  const stepping = controller.stepSimulation();
  gameboy.generation++;
  assert.equal(runBtn.disabled, false);
  await stepping;
  assert.equal(state.cycle, 512);
});

test('Game Boy presents every completed LCD frame even between debugger refreshes', () => {
  const { controller, runtime, state, calls } = createHarness({
    runBatch: 20000,
    uiUpdateCycles: 1000000,
    nowSequence: [1, 5, 5, 6, 8, 8]
  });
  const stops: boolean[] = [];
  let dots = 0;
  Object.assign(runtime, { gameboy: { slice: 8192, pad: { advance: (n: number) => { dots += n; } } } });
  Object.assign(runtime.sim, {
    runner_run_cycles(_n: number, _key: number, _ready: boolean, stopAtFrame: boolean) {
      stops.push(stopAtFrame);
      return { cycles_run: stops.length === 1 ? 8192 : 37, frames_completed: stops.length - 1 };
    }
  });
  controller.runFrame();
  controller.runFrame();
  assert.deepEqual(stops, [true, true]);
  assert.equal(dots, 8229);
  assert.equal(Reflect.get(runtime, 'gameboy').slice, 16384, 'A short VBlank remainder must not reduce the next batch');
  assert.equal(state.uiCyclesPending, 8229);
  assert.equal(calls.filter(call => call === 'refreshStatus').length, 2);
  assert(!calls.includes('refreshWatchTable'));
});

test('a Game Boy worker packet samples each debugger boundary but presents only the final status', () => {
  const { controller, runtime, state, calls } = createHarness({ runBatch: 20000, uiUpdateCycles: 20000 });
  setRunSpeed(runtime, 'normal'); // paced LCD worker
  const inputs: number[] = [];
  const pins: number[] = [];
  Object.assign(runtime, { overview: { sample: (_: number, result: { joystick: number }) => pins.push(result.joystick) } });
  Object.assign(runtime, { gameboy: {
    pad: { advance: (_dots: number, mask: number) => inputs.push(mask) },
    runWorker(_batch: number, _now: number, consume: (sample: object) => void) {
      for (const dots of [20000, 20000, 20000, 10224]) {
        consume({ joystick: dots === 10224 ? 255 : 254, result: {
          cycles_run: dots, frames_completed: dots === 10224 ? 1 : 0
        } });
      }
      return true;
    }
  } });
  controller.runFrame();
  assert.equal(state.cycle, 70224);
  assert.equal(state.uiCyclesPending, 10224);
  assert.deepEqual(inputs, [1, 1, 1, 0]);
  assert.deepEqual(pins, [254, 254, 254, 255]);
  assert.equal(calls.filter(name => name === 'refreshWatchTable').length, 3);
  assert.equal(calls.filter(name => name === 'drainTrace').length, 3);
  assert.equal(calls.filter(name => name === 'refreshApple2Debug').length, 1);
  assert.equal(calls.filter(name => name === 'refreshStatus').length, 1);
  assert.equal(calls.filter(name => name === 'requestFrame').length, 1);
});

test('Game Boy Slow and Max use the exact worker and Normal resumes the LCD clock', async () => {
  let now = 0;
  const { controller, runtime, state, frames } = createHarness({ runBatch: 20000, clock: () => now });
  const batches: number[] = [];
  const starts: number[] = [];
  const board = {
    canDebug: true,
    pad: { advance() {} },
    async advance({ count }: { count: number }) {
      batches.push(count);
      if (batches.length === 2) setRunSpeed(runtime, 'normal');
      return { cycles_run: count, joystick: 255 };
    },
    runWorker() {
      starts.push(state.cycle);
      return true;
    }
  };
  Object.assign(runtime, { gameboy: board });
  setRunSpeed(runtime, 'slow');
  controller.runFrame();
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.deepEqual(batches, [8739]);
  setRunSpeed(runtime, 'max');
  now = 1;
  for (const frame of frames.splice(0)) frame();
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.deepEqual(batches, [8739, 20000]);
  assert.deepEqual(starts, [28739]);
});

test('a traced Game Boy packet updates the visible schematic once while keeping all clock samples', () => {
  const { controller, state, runtime, calls } = createHarness({ traceEnabled: true });
  setRunSpeed(runtime, 'normal'); // paced LCD worker
  state.activeTab = 'componentGraphTab';
  Object.assign(runtime, { gameboy: {
    pad: { advance() {} },
    runWorker(_batch: number, _now: number, consume: (sample: object) => void) {
      for (let i = 0; i < 4; i++) {
        consume({ joystick: 255, result: { cycles_run: 32, frames_completed: 0 } });
      }
      return true;
    }
  } });
  controller.runFrame();
  assert.equal(state.cycle, 128);
  assert.equal(calls.filter(name => name === 'drainTrace').length, 4);
  assert.equal(calls.filter(name => name === 'refreshWatchTable').length, 4);
  assert.equal(calls.filter(name => name === 'refreshActiveComponentTab').length, 1);
  assert.ok(calls.indexOf('refreshActiveComponentTab') > calls.lastIndexOf('drainTrace'));
});

test('Max worker batches continue without presentation callbacks and stop exactly at a breakpoint', async () => {
  const { controller, state, runtime, calls } = createHarness({ stopAt: 23 });
  setRunSpeed(runtime, 'max');
  let batches = 0;
  Object.assign(runtime.sim, {
    async advance({ count }: { count: number }) {
      assert.equal(count, 10);
      if (++batches > 3) throw new Error('Clock restarted');
      const hit = batches === 3 ? { signal: 'debug_pc', value: 0x100n } : undefined;
      return { cycles_run: hit ? 3 : 10, hit, speaker_toggles: 0 };
    }
  });
  controller.runFrame();
  controller.runFrame();
  await new Promise<void>(done => setTimeout(done, 0));
  assert.equal(state.cycle, 23);
  assert.equal(state.running, false);
  assert.equal(batches, 3);
  assert.equal(calls.filter(call => call === 'requestFrame').length, 1);
  assert.equal(calls.filter(call => call === 'refreshApple2Screen').length, 1);
  assert.ok(calls.some(call => call.startsWith('log:Breakpoint hit at cycle 23:')));
});

test('a failed Game Boy debugger finishes the remaining step once on the local state', async () => {
  const { controller, dom, runtime, state, runCalls } = createHarness();
  state.running = false;
  dom.stepTicks.value = '5601';
  let attempts = 0;
  const debug = async () => {
    attempts++;
    if (attempts === 1) return { cycles_run: 4096, speaker_toggles: 0, joystick: 255 };
    board.usingFallback = true;
    board.canDebug = false;
  };
  const board = {
    generation: 1, canDebug: true, usingFallback: false, advance: debug,
    stopPlayback() {}, pad: { advance() {} }
  };
  Object.assign(runtime, { gameboy: board });
  await controller.stepSimulation();
  assert.equal(state.cycle, 5601);
  assert.deepEqual(runCalls, [512, 512, 481]);
  assert.equal(attempts, 2);
});
