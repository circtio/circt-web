import { describeLocalPlan } from '../../app/components/sim/runtime/execution_plan';
import { WasmIrSimulator } from '../../app/components/sim/runtime/wasm_ir_simulator';
import { createWasmImportObject } from '../../app/components/sim/controllers/runtime_controller';
import type { ReadAsset, Machine } from '../machine';
import type { Command, Sample } from '../protocol';

const start = 0x80000000;
const lastEdge = 7;
// The store lab boots in machine mode. Set MPP=S and mepc, return to
// supervisor mode and enable Sv32 with a root at physical address 0x1000.
const supervisorProgram = [
  0x000010b7, 0x80008093, 0x30009073,             // mstatus = 0x800
  0x800000b7, 0x01c08093, 0x34109073, 0x30200073, // mepc = 0x8000001c, mret
  0x800000b7, 0x00108093, 0x18009073,             // satp = 0x80000001
  0x00001137, 0x05900093, 0x00110023, 0x0000006f  // x2 = 0x1000, x1 = 'Y', sb, jal
];
const supervisorEdges = supervisorProgram.length - 1;
const probes = [
  'inst_addr', 'inst_data', 'data_re', 'data_rdata', 'irq_external',
  'rs1', 'rs2', 'rd', 'rs1_data', 'rs2_data', 'reg_write_final', 'imm', 'rd_data',
  'alu_a', 'alu_b', 'alu_result', 'branch', 'branch_taken', 'branch_target', 'pc_plus4',
  'data_vaddr', 'data_paddr', 'data_funct3', 'satp_translate', 'data_page_fault', 'priv_mode',
  'data_ptw_addr1', 'data_ptw_addr0', 'data_ptw_pte1', 'data_ptw_pte0',
  'data_eff_perm_w', 'trap_taken', 'trap_cause', 'trap_tval'
];
const clamp = (n: number, low: number, high: number) => Math.max(low, Math.min(high, Math.trunc(n)));

// ADDI sign-extends its 12-bit immediate. The two branch words differ only
// at funct3[1]. Both use a displacement of +8 from the branch's own PC.
function program(lhs: number, rhs: number, bit13: number) {
  return [
    (lhs << 20) | 0x513,        // addi x10, x0, lhs
    (rhs << 20) | 0x593,        // addi x11, x0, rhs
    0x05900093,                 // addi x1, x0, 'Y'
    0x00b54463 | (bit13 << 13), // blt[u] x10, x11, +8
    0x04e00093,                 // addi x1, x0, 'N'
    0x10000137,                 // lui x2, 0x10000
    0x00110023,                 // sb x1, 0(x2)
    0x0000006f                  // jal x0, 0
  ];
}

function littleEndian(words: number[]) {
  const bytes = new Uint8Array(4 * words.length);
  const view = new DataView(bytes.buffer);
  words.forEach((word, i) => view.setUint32(i * 4, word, true));
  return bytes;
}

/** Replay up to seven branch-program edges or thirteen Sv32 setup/store edges.
 * The CPU chooses the next PC, and the board's UART supplies the answer. */
export async function createRiscv(read: ReadAsset, inspect = false, preset = ''): Promise<Machine> {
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
  let mapping = 0, faulted = 0;
  const storeLab = preset === 'store';
  let trace: Sample[] = [];

  function snapshot(): Sample {
    const sample: Sample = {
      ticks,
      text: uartByte ? String.fromCharCode(uartByte) : '',
      pins: {
        lhs, rhs, bit13, ...branch,
        debug_x10: pin('debug_x10'), debug_x11: pin('debug_x11'),
        debug_x1: pin('debug_x1'), debug_x2: pin('debug_x2'),
        debug_pc: pin('debug_pc'), debug_inst: pin('debug_inst'), pc_next: pin('pc_next'),
        data_we: pin('data_we'), data_addr: pin('data_addr'), data_wdata: pin('data_wdata'),
        // Stop presenting after the first byte or trap, leaving the CPU untouched.
        uartByte, halted: Number(!!(uartByte || faulted))
      }
    };
    if (inspect || storeLab) for (const name of probes) sample.pins[name] = pin(name);
    if (storeLab) Object.assign(sample.pins, { mapping, faulted });
    return sample;
  }

  function current(): Sample {
    return inspect ? { ...trace.at(-1)!, trace: trace.slice() } : snapshot();
  }

  function step() {
    if (uartByte || faulted) return;
    if (mapping) faulted = pin('data_page_fault');
    if (ticks >= (mapping ? supervisorEdges : lastEdge) || sim.runner_run_cycles(1)?.cycles_run !== 1) {
      throw new Error('The RISC-V program did not reach its UART write or trap');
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
    if (inspect) trace.push(snapshot());
  }

  function replay(edge: number, stopAtStore = false) {
    if (mapping) {
      // Root slot 512 maps the instruction superpage. Data uses slot 0 and
      // then slot 1 in a second table. Only W (bit 2) changes in the leaf.
      const tables = [[0x1800, 0x2000000b], [0x1000, 0x801], [0x2004, mapping === 1 ? 0x04000007 : 0x04000003]];
      for (const [address, pte] of tables) {
        if (!sim.runner_load_memory(littleEndian([pte]), address)) throw new Error('Cannot set up Sv32 tables');
      }
    }
    const words = mapping ? supervisorProgram : program(lhs, rhs, bit13);
    if (!sim.runner_load_memory(littleEndian(words), start)
        || !sim.runner_set_reset_vector(start) || !sim.runner_riscv_clear_uart_tx()) {
      throw new Error('Unable to load the RISC-V program');
    }
    sim.reset();
    ticks = uartByte = faulted = 0;
    branch = { branchSeen: 0 };
    if (inspect) trace = [snapshot()];
    while (ticks < edge && !uartByte && !faulted) {
      if (stopAtStore && (pin('data_we') || pin('data_page_fault'))) break;
      step();
    }
  }

  function apply(command: Command): Sample {
    if (command.type === 'step') step();
    if (command.type === 'reset') replay(0);
    if (command.type === 'control' && Number.isFinite(command.value)) {
      const value = command.value;
      if (storeLab && command.name === 'mapping') {
        if (Number.isInteger(value) && value >= 0 && value <= 2) {
          mapping = value;
          replay(mapping ? supervisorEdges : lastEdge, true);
        }
        return current();
      }
      if (mapping && command.name !== 'seek') return current();
      // Changing a completed experiment recomputes the byte, even when the
      // new path needs a different number of edges.
      let edge = uartByte ? lastEdge : preset === 'registers' ? ticks : Math.max(ticks, 3);
      switch (command.name) {
        case 'lhs': lhs = clamp(value, -2048, 2047); break;
        case 'rhs': rhs = clamp(value, -2048, 2047); break;
        case 'bit13': bit13 = clamp(value, 0, 1); break;
        case 'seek': edge = clamp(value, 0, mapping ? supervisorEdges : lastEdge); break;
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
    if (preset === 'store') replay(lastEdge, true);
    else replay(preset === 'registers' ? 0 : 3);
    return { current, apply, close: () => sim.destroy() };
  } catch (error) {
    sim.destroy();
    throw error;
  }
}
