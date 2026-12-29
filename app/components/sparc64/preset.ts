import { guest, sparcModel } from './model';

export const sparcPreset = {
  id: 'sparc64',
  label: 'SPARC64 · Dual core',
  simIrPath: './assets/sparc64/ports.json',
  explorerIrPath: './assets/sparc64/hierarchy.json',
  preferredTab: 'ioTab',
  preferredBackend: 'verilator',
  simulators: { verilator: sparcModel },
  traceEnabledOnLoad: false,
  timing: { cyclesPerHertz: 1, hertzLabel: 'CPU' },
  // At Normal the 3,663-clock program takes about ten seconds.
  defaults: { stepTicks: 1, runBatch: 6, uiUpdateCycles: 6 },
  io: {
    enabled: true, api: 'sparc64',
    memory: { addressSpace: 0x20000, dumpStart: guest.mailboxBase, dumpLength: guest.mailboxSize },
    display: { enabled: true, mode: 'sparc64' },
    keyboard: { enabled: false },
    watchSignals: ['core0_pc_lo', 'core1_pc_lo', 'wb_count', 'input_reads', 'mailbox_status', 'mailbox_result']
  }
};
