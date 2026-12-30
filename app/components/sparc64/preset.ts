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
  // At Normal a 160-clock batch per frame gives the drawing about ten seconds.
  defaults: { stepTicks: 1, runBatch: 160, uiUpdateCycles: 160 },
  io: {
    enabled: true, api: 'sparc64',
    memory: { addressSpace: 0x20000, dumpStart: guest.mailboxBase, dumpLength: guest.mailboxSize },
    display: { enabled: true, mode: 'sparc64' },
    keyboard: { enabled: false },
    watchSignals: ['core0_pc_lo', 'core1_pc_lo', 'wb_count', 'mailbox_writes', 'mailbox_status', 'mailbox_result']
  }
};
