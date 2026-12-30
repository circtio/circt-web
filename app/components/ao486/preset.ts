import { ao486Model } from './model';
import { ao486SystemModel } from './system_model';

const base = {
  id: 'ao486',
  autoStartupKey: true,
  preferredTab: 'ioTab',
  preferredBackend: 'verilator',
  traceEnabledOnLoad: false,
  defaults: { stepTicks: 1, runBatch: 2000, uiUpdateCycles: 2000 }
};

const io = {
  enabled: true,
  memory: { addressSpace: 16 * 1024 * 1024, dumpStart: 0x7c00, dumpLength: 512 },
  display: {
    enabled: true, mode: 'vga_text',
    text: { start: 0xb8000, width: 80, height: 25, rowStride: 160 }
  },
  watchSignals: ['trace_wr_eip', 'avm_address', 'avm_read', 'avm_write', 'io_write_address']
};

export const ao486Preset = {
  ...base,
  label: 'AO486 · Full system · MS-DOS 6.22',
  simIrPath: './assets/ao486/system_ports.json',
  explorerIrPath: './assets/ao486/system_hierarchy.json',
  simulators: { verilator: ao486SystemModel },
  timing: { cyclesPerHertz: 1, hertzLabel: 'System' },
  io: {
    ...io,
    api: 'ao486_system',
    keyboard: { enabled: true, mode: 'ps2', upperCase: false },
    watchSignals: [...io.watchSignals, 'dma_floppy_req', 'interrupt_do', 'video_vsync', 'ps2_kbclk_in']
  }
};

// The original CPU-only model and its worker bus are still available for
// comparison. A failed full-system load never silently changes the board.
export const ao486CpuPreset = {
  ...base,
  label: 'AO486 · CPU only · MS-DOS 6.22',
  simIrPath: './assets/ao486/ports.json',
  explorerIrPath: './assets/ao486/hierarchy.json',
  simulators: { verilator: ao486Model },
  timing: { cyclesPerHertz: 1, hertzLabel: 'CPU' },
  io: {
    ...io,
    api: 'ao486',
    keyboard: { enabled: true, mode: 'bios', upperCase: false }
  }
};

export function selectAo486Preset(search: string) {
  const params = new URLSearchParams(search);
  const preset = params.get('board') === 'cpu' ? ao486CpuPreset : ao486Preset;
  return params.get('startupKey') === 'off' ? { ...preset, autoStartupKey: false } : preset;
}
