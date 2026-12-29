import { verifyDigest } from '../app/components/sim/runtime/execution_plan';
import { createMachine, type Machine } from './machine';
import type { Demo, Reply, Request, Sample } from './protocol';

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

function publish(sample: Sample, timed = false, history?: Sample[]) {
  if (sample.pins.halted) cancel();
  if (timed) awaitingPaint = true;
  const reply: Reply = { type: 'sample', sample, history, timed, running };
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

self.onmessage = async (event: MessageEvent<Request>) => {
  const command = event.data;
  try {
    if (command.type === 'open') {
      demo = command.demo;
      const preset = command.preset ?? '';
      period = demo === 'gameboy' && preset === 'stop' ? 300 : demo === 'gameboy' ? 1000 * 70224 / 4194304 :
        demo === 'apple2' ? 110 : demo === 'riscv' ? 720 : 630;
      machine = await createMachine(demo, read, command.inspect, preset);
      if (preset && (demo === 'cpu' || demo === 'mos6502' || demo === 'apple2')) {
        machine.apply({ type: 'control', name: 'program', value: preset === 'x' ? 2 : 1 });
      }
      initialize(command.inputs);
      return;
    }
    if (!machine) return;
    if (command.type === 'presented') {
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
