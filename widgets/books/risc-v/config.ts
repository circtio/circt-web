import type { Book } from '../types';

const config: Book = {
  id: 'risc-v', demo: 'riscv', preset: 'echo', title: 'RV32 serial echo', unit: 'clock', limit: 63,
  inputs: [
    { name: 'program', label: 'Firmware', value: 0, choices: [
      [0, 'Polling'], [1, 'Sv32 writable'], [2, 'Sv32 read only'], [3, 'UART interrupt']
    ] },
    { name: 'arrival', label: 'Queue after clock', value: 4, min: 0, max: 40 },
    { name: 'count', label: 'Queue length', value: 1, choices: [[0, 'No input'], [1, 'One byte'], [2, 'Two bytes']] },
    { name: 'byte', label: 'First byte', value: 65, min: 0, max: 255, hex: 2 },
    { name: 'second', label: 'Second byte', value: 66, min: 0, max: 255, hex: 2, visibleWhen: { count: 2 } }
  ],
  readings: [
    { pin: 'debug_pc', label: 'PC', hex: 8 },
    { pin: 'debug_inst', label: 'Instruction', hex: 8 },
    { pin: 'debug_x10', label: 'x10', hex: 8 },
    { pin: 'debug_x1', label: 'x1', hex: 8 },
    { pin: 'data_addr', label: 'Data bus', hex: 8 },
    { pin: 'tx_count', label: 'TX count' }
  ],
  checkpoints: [
    { id: 'entry', label: 'Reset vector', tick: 0,
      probes: ['debug_pc', 'inst_addr', 'inst_data', 'data_re', 'data_we'],
      expect: { debug_pc: 0x80000000, inst_data: 0x100005b7, data_re: 0, data_we: 0 } },
    { id: 'fetch', label: 'Decode LUI', tick: 0,
      probes: ['inst_data', 'debug_inst', 'rd', 'imm', 'pc_next'],
      expect: { inst_addr: 0x80000000, rd: 11, imm: 0x10000000, pc_next: 0x80000004 } },
    { id: 'base', label: 'UART base in x11', tick: 1,
      probes: ['debug_x11', 'rd', 'rd_data', 'reg_write_final', 'rs1_data', 'debug_x1'],
      expect: { debug_x11: 0x10000000, rs1: 11, rs1_data: 0x10000000, rd: 1 } },
    { id: 'status', label: 'Read line status', tick: 4,
      probes: ['data_re', 'data_addr', 'data_funct3', 'data_rdata', 'debug_x1'],
      expect: { data_re: 1, data_addr: 0x10000005, data_funct3: 4, data_rdata: 0x60 } },
    { id: 'retry', label: 'Retry the status load', tick: 6,
      probes: ['branch_taken', 'branch', 'rs1_data', 'branch_target', 'pc_next', 'debug_pc'],
      expect: { branch: 1, branch_taken: 1, rs1_data: 0, pc_next: 0x80000004 } },
    { id: 'receive', label: 'Read the receive buffer', tick: 10,
      probes: ['data_rdata', 'data_addr', 'data_re', 'rd_data', 'debug_x10'],
      expect: { data_addr: 0x10000000, data_re: 1, data_rdata: 65, debug_x10: 0 } },
    { id: 'transmit', label: 'Write the transmit register', tick: 14,
      probes: ['data_we', 'data_addr', 'data_wdata', 'rs2_data', 'debug_x10', 'data_re'],
      expect: { data_we: 1, data_addr: 0x10000000, data_wdata: 65, tx_count: 0 } },
    { id: 'loop', label: 'Dependency and redirect', tick: 15,
      probes: ['pc_next', 'debug_pc', 'rd', 'rd_data', 'rs1_data', 'data_we'],
      expect: { debug_pc: 0x80000024, rd: 0, pc_next: 0x80000004, tx_count: 1 } },
    { id: 'supervisor', label: 'Supervisor load', tick: 17, inputs: { program: 1 },
      probes: ['priv_mode', 'satp_translate', 'debug_pc', 'data_vaddr', 'data_addr', 'data_re'],
      expect: { priv_mode: 1, satp_translate: 1, data_vaddr: 0x1000, data_addr: 0x10000000 } },
    { id: 'fault', label: 'Store page fault', tick: 21, inputs: { program: 2 },
      probes: ['data_page_fault', 'data_ptw_pte0', 'data_eff_perm_w', 'data_we', 'trap_cause', 'trap_tval'],
      expect: { data_page_fault: 1, trap_cause: 15, trap_tval: 0x1000, data_we: 0, tx_count: 0 } },
    { id: 'irq', label: 'External interrupt', tick: 24, inputs: { program: 3, arrival: 22 },
      probes: ['irq_external', 'trap_taken', 'trap_cause', 'pc_next', 'data_addr', 'data_rdata'],
      expect: { irq_external: 1, trap_taken: 1, trap_cause: 0x80000009, pc_next: 0x80000080 } },
    { id: 'complete', label: 'Complete source 10', tick: 28, inputs: { program: 3, arrival: 22 },
      probes: ['data_addr', 'data_re', 'data_rdata', 'data_we', 'data_wdata', 'irq_external'],
      expect: { data_addr: 0x0c200004, data_we: 1, data_wdata: 10, tx_count: 1 } }
  ],
  tests: [
    { name: 'Empty queue keeps polling', tick: 63, inputs: { count: 0 },
      expect: { branch: 1, branch_taken: 1, tx_count: 0 } },
    { name: 'NUL produces one byte', tick: 15, inputs: { byte: 0 },
      expect: { tx_byte: 0, tx_count: 1 } },
    { name: 'Second byte retains bit 7', tick: 24, inputs: { count: 2, second: 0xff },
      expect: { debug_x10: 255, tx_byte: 255, tx_count: 2 } },
    { name: 'Writable UART leaf', tick: 22, inputs: { program: 1, byte: 0x63 },
      expect: { priv_mode: 1, tx_byte: 0x63, tx_count: 1 } },
    { name: 'Read-only leaf traps before TX', tick: 24, inputs: { program: 2 },
      expect: { priv_mode: 3, debug_x1: 15, debug_x2: 0x1000, tx_count: 0 } },
    { name: 'Two interrupts drain two bytes', tick: 34, inputs: { program: 3, arrival: 22, count: 2 },
      expect: { data_wdata: 10, tx_count: 2, tx_byte: 66 } }
  ]
};
export default config;
