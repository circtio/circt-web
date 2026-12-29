import { describeLocalPlan } from '../../../app/components/sim/runtime/execution_plan';
import { WasmIrSimulator } from '../../../app/components/sim/runtime/wasm_ir_simulator';
import { createWasmImportObject } from '../../../app/components/sim/controllers/runtime_controller';
import type { Machine, ReadAsset } from '../../machine';
import type { Command, Sample } from '../../protocol';
import names from '../../models/probe_names.json';
import { accepts } from '../catalog';
import config from './config';
import image from './image.json';

const defaults = Object.fromEntries(config.inputs.map(({ name, value }) => [name, value]));
const hex = (n: number) => '0x' + n.toString(16).toUpperCase().padStart(2, '0');
const show = (n: number) => hex(n) + (n >= 32 && n < 127 ? ' (' + String.fromCharCode(n) + ')' : '');

export async function create(read: ReadAsset): Promise<Machine> {
  const [wasm, plan] = await Promise.all([
    read('assets/pkg/ir_interpreter.wasm'), read('widgets/models/riscv.rhdp')
  ]);
  const module = await WebAssembly.compile(wasm as Uint8Array<ArrayBuffer>);
  const instance = new WebAssembly.Instance(module, createWasmImportObject());
  const sim = new WasmIrSimulator(instance, describeLocalPlan(plan), 'interpreter', 14, plan);
  const inputs = { ...defaults };
  const trace: Sample[] = [];
  let tx = new Uint8Array(0);

  function record() {
    const pins: Sample['pins'] = { ...inputs };
    for (const name of names.riscv) pins[name] = sim.peek(name) >>> 0;
    const length = sim.runner_riscv_uart_tx_len();
    if (length !== tx.length) tx = Uint8Array.from(sim.runner_riscv_uart_tx_bytes(0, length));
    // A NUL byte is a successful transfer. Count bytes independently of value.
    pins.tx_count = tx.length;
    pins.tx_byte = tx.at(-1) ?? 0;
    trace.push({ ticks: trace.length, pins });
  }

  function writeWords(address: number, words: number[]) {
    const bytes = new Uint8Array(words.length * 4);
    const view = new DataView(bytes.buffer);
    words.forEach((word, i) => view.setUint32(i * 4, word, true));
    if (!sim.runner_load_memory(bytes, address)) throw new Error('Cannot write the RV32 image');
  }

  function boot() {
    const irq = inputs.program === 3;
    const paged = inputs.program === 1 || inputs.program === 2;
    const tables = inputs.program === 2 ? image.protected : image.writable;
    // Reset clears peripheral state. Memory persists, so reinitialize every
    // location that can vary, including page-table entries and the vector.
    for (const [address, word] of Object.entries(tables)) writeWords(Number(address), [paged ? word : 0]);
    const code = Array<number>((image.vector - image.entry) / 4 + image.handler.length).fill(0);
    const body = irq ? image.interrupts : paged ? image.supervisor : image.polling;
    code.splice(0, body.length, ...body);
    const handler = irq ? image.handler : image.fault;
    code.splice((image.vector - image.entry) / 4, handler.length, ...handler);
    writeWords(image.entry, code);
    if (!sim.runner_set_reset_vector(image.entry)) throw new Error('Cannot set the RV32 reset vector');
    sim.reset();
    trace.length = 0;
    tx = new Uint8Array(0);
    record();
  }

  function seek(target: number) {
    const to = Math.max(0, Math.min(config.limit, target));
    if (to < trace.length - 1) boot();
    while (trace.length <= to) {
      // Time t is the observation after t edges. Queue an external byte only
      // after that observation, before advancing the hardware to t + 1.
      if (trace.length - 1 === inputs.arrival && inputs.count > 0) {
        const bytes = Uint8Array.of(inputs.byte, inputs.second).subarray(0, inputs.count);
        if (!sim.runner_riscv_uart_receive_bytes(bytes)) throw new Error('RV32 UART rejected the RX queue');
      }
      if (sim.runner_run_cycles(1)?.cycles_run !== 1) throw new Error('RV32 clock stalled');
      record();
    }
  }

  function current(): Sample {
    const sample = trace[trace.length - 1];
    const text = 'UART TX   ' + (tx.length ? Array.from(tx, show).join('  ') : 'empty');
    return { ...sample, text, ended: sample.ticks === config.limit, trace: trace.slice() };
  }

  function apply(command: Command) {
    if (command.type === 'step') seek(trace.length);
    if (command.type === 'reset') {
      Object.assign(inputs, defaults);
      boot();
    }
    if (command.type === 'control' && Number.isSafeInteger(command.value)) {
      const { name, value } = command;
      if (name === 'seek') seek(value);
      else {
        const input = config.inputs.find(field => field.name === name);
        if (input && accepts(input, value) && inputs[name] !== value) {
          const target = trace.length - 1;
          inputs[name] = value;
          boot();
          seek(target);
        }
      }
    }
    return current();
  }

  try {
    if (sim.runner_kind() !== 'riscv') throw new Error('Expected RV32 board');
    boot();
    return { current, apply, close: () => sim.destroy() };
  } catch (error) {
    sim.destroy();
    throw error;
  }
}
