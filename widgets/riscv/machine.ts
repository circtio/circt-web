import { describeLocalPlan } from '../../app/components/sim/runtime/execution_plan';
import { WasmIrSimulator } from '../../app/components/sim/runtime/wasm_ir_simulator';
import { createWasmImportObject } from '../../app/components/sim/controllers/runtime_controller';
import type { ReadAsset, Machine } from '../machine';
import type { Command, Sample } from '../protocol';

const start = 0x80000000;
const lastEdge = 7;
const clamp = (n: number, low: number, high: number) => Math.max(low, Math.min(high, Math.trunc(n)));

// ADDI sign-extends its 12-bit immediate. The two branch words differ only
// at funct3[1]. Both use a displacement of +8 from the branch's own PC.
function program(lhs: number, rhs: number, bit13: number) {
  const words = [
    (lhs << 20) | 0x513,        // addi x10, x0, lhs
    (rhs << 20) | 0x593,        // addi x11, x0, rhs
    0x05900093,                 // addi x1, x0, 'Y'
    0x00b54463 | (bit13 << 13), // blt[u] x10, x11, +8
    0x04e00093,                 // addi x1, x0, 'N'
    0x10000137,                 // lui x2, 0x10000
    0x00110023,                 // sb x1, 0(x2)
    0x0000006f                  // jal x0, 0
  ];
  const bytes = new Uint8Array(4 * words.length);
  const view = new DataView(bytes.buffer);
  words.forEach((word, i) => view.setUint32(i * 4, word, true));
  return bytes;
}

/** The worker replays at most seven rising edges, including when scrubbing.
 * The CPU chooses the next PC, and the board's UART supplies the answer. */
export async function createRiscv(read: ReadAsset): Promise<Machine> {
  const [wasm, plan] = await Promise.all([
    read('assets/pkg/ir_interpreter.wasm'), read('widgets/models/riscv.rhdp')
  ]);
  const module = await WebAssembly.compile(wasm as Uint8Array<ArrayBuffer>);
  const instance = new WebAssembly.Instance(module, createWasmImportObject());
  const sim = new WasmIrSimulator(instance, describeLocalPlan(plan), 'interpreter', 14, plan);
  const pin = (name: string): number => sim.peek(name) >>> 0;
  let lhs = -1, rhs = 1, bit13 = 0, ticks = 0;
  let branch: Sample['pins'] = {};
  let uartByte = 0;

  function current(): Sample {
    return {
      ticks,
      text: uartByte ? String.fromCharCode(uartByte) : '',
      pins: {
        lhs, rhs, bit13, ...branch,
        debug_x10: pin('debug_x10'), debug_x11: pin('debug_x11'),
        debug_x1: pin('debug_x1'), debug_x2: pin('debug_x2'),
        debug_pc: pin('debug_pc'), debug_inst: pin('debug_inst'), pc_next: pin('pc_next'),
        data_we: pin('data_we'), data_addr: pin('data_addr'), data_wdata: pin('data_wdata'),
        // Stop the widget at the first byte. The hardware itself spins at JAL.
        uartByte, halted: Number(uartByte !== 0)
      }
    };
  }

  function step() {
    if (uartByte) return;
    if (ticks >= lastEdge || sim.runner_run_cycles(1)?.cycles_run !== 1) {
      throw new Error('The RISC-V program did not reach its UART write');
    }
    ticks++;
    // Capture these combinational nets only during the branch. They carry
    // unrelated values once the next instruction enters the decoder.
    if (pin('branch')) {
      branch = {
        branchSeen: 1, branchWord: pin('debug_inst'), funct3: pin('branch_cond__funct3'),
        signedLt: pin('branch_cond__signed_lt'), taken: pin('branch_taken'),
        fallthrough: pin('pc_plus4'), target: pin('branch_target'), afterBranch: pin('pc_next')
      };
    }
    if (sim.runner_riscv_uart_tx_len()) uartByte = sim.runner_riscv_uart_tx_bytes(0, 1)[0];
  }

  function replay(edge: number, stopAtStore = false) {
    if (!sim.runner_load_memory(program(lhs, rhs, bit13), start)
        || !sim.runner_set_reset_vector(start) || !sim.runner_riscv_clear_uart_tx()) {
      throw new Error('Unable to load the RISC-V program');
    }
    sim.reset();
    ticks = uartByte = 0;
    branch = { branchSeen: 0 };
    while (ticks < edge && !uartByte && !(stopAtStore && pin('data_we'))) step();
  }

  function apply(command: Command): Sample {
    if (command.type === 'step') step();
    if (command.type === 'reset') replay(0);
    if (command.type === 'control' && Number.isFinite(command.value)) {
      const value = command.value;
      // Changing a completed experiment recomputes the byte, even when the
      // new path needs a different number of edges.
      let edge = uartByte ? lastEdge : Math.max(ticks, 3);
      switch (command.name) {
        case 'lhs': lhs = clamp(value, -2048, 2047); break;
        case 'rhs': rhs = clamp(value, -2048, 2047); break;
        case 'bit13': bit13 = clamp(value, 0, 1); break;
        case 'seek': edge = clamp(value, 0, lastEdge); break;
        case 'store':
        case 'example':
          lhs = -1;
          rhs = 1;
          bit13 = clamp(value, 0, 1);
          edge = lastEdge;
          break;
        default: return current();
      }
      replay(edge, command.name === 'store');
    }
    return current();
  }

  try {
    if (sim.runner_kind() !== 'riscv') throw new Error('Expected the RISC-V board');
    replay(3);
    return { current, apply, close: () => sim.destroy() };
  } catch (error) {
    sim.destroy();
    throw error;
  }
}
