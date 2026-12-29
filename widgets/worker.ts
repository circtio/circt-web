import { finished } from './protocol';
import { bookFor, checkpointFor } from './books/catalog';
import { restore } from './books/replay';
import type { Book } from './books/types';
import { runChecks } from './checks';
import { verifyDigest } from '../app/components/sim/runtime/execution_plan';
import { createMachine, type Machine } from './machine';
import type { BenchReply, BenchRequest, Condition, Demo, Reply, Request, Sample, Stop } from './protocol';

// The build fixes a content digest and a relative URL for each allowed input.
declare const WIDGET_ASSETS: Record<string, { path: string; sha256: string }>;
async function read(path: string) {
  const entry = WIDGET_ASSETS[path];
  if (!entry) throw new Error('This build does not include ' + path);
  const response = await fetch(new URL(entry.path, import.meta.url));
  if (!response.ok) throw new Error('Cannot load ' + path);
  const data = new Uint8Array(await response.arrayBuffer());
  verifyDigest(data, entry.sha256, path);
  return data;
}

let machine: Machine | undefined;
let demo: Demo;
let program: Book | undefined;
let opening: Extract<Request, { type: 'open' }>;
let running = false;
let awaitingPaint = false;
let due = 0;
let timer: ReturnType<typeof setTimeout> | undefined;
let period = 600;

function cancel() {
  running = false;
  clearTimeout(timer);
  timer = undefined;
}

function fail(error: unknown) {
  cancel();
  machine?.close();
  machine = undefined;
  postMessage({ type: 'error', message: error instanceof Error ? error.message : 'Simulation failed' } satisfies Reply);
}

function publish(sample: Sample, timed = false, history?: Sample[], stop?: Stop) {
  if (finished(sample)) cancel();
  if (timed) awaitingPaint = true;
  const reply: Reply = { type: 'sample', sample, history, stop, timed, running };
  postMessage(reply, { transfer: sample.pixels ? [sample.pixels.buffer as ArrayBuffer] : [] });
}

// Leave at most one animation frame waiting for the browser. Rebase the
// deadline after suspension so the emulator never attempts to catch up.
function schedule() {
  if (!machine || !running || awaitingPaint || timer !== undefined) return;
  timer = setTimeout(() => {
    timer = undefined;
    if (!running || !machine) return;
    try {
      due = Math.max(due + period, performance.now());
      publish(machine.apply({ type: 'step' }), true);
    } catch (error) { fail(error); }
  }, Math.max(0, due - performance.now()));
}

function initialize(inputs: Record<string, number> = {}) {
  if (!machine) return;
  const history: Sample[] = [];
  if (demo === 'counter') {
    history.push(machine.current());
    for (let i = 0; i < 9; i++) history.push(machine.apply({ type: 'step' }));
  }
  if (demo === 'adder' || demo === 'gates') {
    // Even the clickable truth table is sampled from the compiled design.
    const count = demo === 'adder' ? 8 : 4;
    for (let i = 0; i < count; i++) {
      const index = demo === 'adder' ? i : i << 1;
      history.push(machine.apply({ type: 'inputs', a: index >> 2, b: (index >> 1) & 1, cin: index & 1 }));
    }
    machine.apply({ type: 'inputs', a: inputs.a ?? 1, b: inputs.b ?? 0, cin: inputs.cin ?? 1 });
  } else if (demo === 'cpu' && Object.keys(inputs).length) {
    machine.apply({ type: 'reset', lhs: inputs.lhs, rhs: inputs.rhs });
  } else {
    for (const [name, value] of Object.entries(inputs)) machine.apply({ type: 'control', name, value });
  }
  publish(machine.current(), false, history);
}

// A condition always resumes at the *next* observation. CPU8 is clocked
// individually so an instruction step cannot skip a one-cycle write strobe.
// Apple II reports text stores at their actual master clock timestamps.
function runUntil(current: Machine, { signal, expected }: Condition) {
  cancel();
  const step = !program && demo === 'cpu' ? { type: 'control', name: 'cycle', value: 1 } as const :
    !program && demo === 'gameboy' ? { type: 'control', name: 'dots', value: 1 } as const : { type: 'step' } as const;
  let sample = current.current();
  const history: Sample[] = [];
  let reason: Stop['reason'] = 'limit';
  for (let i = 0; i < 64 && !finished(sample); i++) {
    sample = current.apply(step);
    if (!sample.trace) history.push({ ticks: sample.ticks, pins: sample.pins });
    if (sample.pins[signal] === expected) {
      reason = 'matched';
      break;
    }
  }
  if (finished(sample) && reason !== 'matched') reason = sample.pins.halted ? 'halted' : 'ended';
  publish(sample, false, history.length ? history : undefined, { reason, signal, expected });
}

// Keep the reader's checkpoint, inputs and clocks separate from this replay.
// Transfer only the two LCDs for the current observation, never Wasm memory.
async function compareFrames() {
  const neutral = await createMachine('gameboy', read);
  let right: Machine | undefined;
  try {
    right = await createMachine('gameboy', read);
    for (const game of [neutral, right]) game.apply({ type: 'reset', scene: 'level1' });
    right.apply({ type: 'key', source: 'ArrowRight', bit: 1, down: true });
    for (let offset = 0; offset <= 30; offset++) {
      const a = offset ? neutral.apply({ type: 'step' }) : neutral.current();
      const b = offset ? right.apply({ type: 'step' }) : right.current();
      if (!a.pixels || !b.pixels || a.ticks !== b.ticks || a.pins.frame !== b.pins.frame) {
        throw new Error('The two LCD samples are out of sync.');
      }
      const pair = { type: 'frames', offset, frame: a.pins.frame, ticks: a.ticks,
        neutral: a.pixels.slice(), right: b.pixels.slice() } satisfies BenchReply;
      postMessage(pair, { transfer: [pair.neutral.buffer, pair.right.buffer] });
    }
  } finally {
    right?.close();
    neutral.close();
  }
  postMessage({ type: 'done' } satisfies BenchReply);
}

self.onmessage = async (event: MessageEvent<Request | BenchRequest>) => {
  const command = event.data;
  try {
    if (command.type === 'tests') {
      const results = await runChecks(command.demo, command.preset, read, command.checkpoint);
      postMessage({ type: 'tests', results } satisfies BenchReply);
      return;
    }
    if (command.type === 'frames') {
      await compareFrames();
      return;
    }
    if (command.type === 'open') {
      opening = command;
      demo = command.demo;
      const preset = command.preset ?? '';
      program = bookFor(demo, preset);
      period = program ? 320 : demo === 'gameboy' && preset === 'stop' ? 300 : demo === 'gameboy' ? 1000 * 70224 / 4194304 :
        demo === 'apple2' ? 110 : demo === 'riscv' ? 720 : 630;
      machine = await createMachine(demo, read, command.inspect, preset);
      if (program) {
        publish(restore(machine, program, command.checkpoint, command.inputs, command.tick));
        return;
      }
      if (preset && (demo === 'cpu' || demo === 'mos6502' || demo === 'apple2')) {
        machine.apply({ type: 'control', name: 'program', value: preset === 'x' ? 2 : 1 });
      }
      initialize(command.inputs);
      return;
    }
    if (!machine) return;
    if (command.type === 'restore') {
      if (!program) return;
      cancel();
      publish(restore(machine, program, opening.checkpoint, opening.inputs, opening.tick));
    } else if (command.type === 'checkpoint') {
      const point = program && checkpointFor(program, command.id);
      if (!program || !point) return;
      cancel();
      const { pins } = machine.current();
      // Carry user inputs forward unless a chapter switches workloads.
      const keep = program.inputs.filter(({ name }) =>
        !program!.checkpoints.some(p => Object.hasOwn(p.inputs ?? {}, name)));
      publish(restore(machine, program, point.id, Object.fromEntries(keep.map(({ name }) => [name, pins[name]]))));
    } else if (command.type === 'until') {
      runUntil(machine, command);
    } else if (command.type === 'presented') {
      awaitingPaint = false;
      schedule();
    } else if (command.type === 'run') {
      if (!command.enabled) {
        cancel();
        publish(machine.apply({ type: 'release' }));
      } else if (!running) {
        running = true;
        due = performance.now();
        schedule();
      }
    } else {
      if (command.type === 'reset') cancel();
      publish(machine.apply(command));
    }
  } catch (error) { fail(error); }
};
