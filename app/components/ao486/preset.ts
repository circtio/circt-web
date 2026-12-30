import { ao486Model } from './model';
import { ao486SystemModel } from './system_model';

const base = {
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
  id: 'ao486',
  label: 'AO486 · Full system · MS-DOS 6.22',
  simIrPath: './assets/ao486/system_ports.json',
  explorerIrPath: './assets/ao486/system_hierarchy.json',
  simulators: { verilator: ao486SystemModel },
  timing: { cyclesPerHertz: 1, hertzLabel: 'System' },
  io: {
    ...io,
    api: 'ao486_system',
    sound: { enabled: true, mode: 'pc_speaker' },
    keyboard: { enabled: true, mode: 'ps2', upperCase: false },
    watchSignals: [...io.watchSignals, 'dma_floppy_req', 'interrupt_do', 'video_vsync', 'ps2_kbclk_in']
  }
};

// The CPU-only model with compiled host peripherals is available for
// comparison. A failed full-system load never silently changes the board.
export const ao486CpuPreset = {
  ...base,
  id: 'ao486_cpu',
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

type Ao486Runner = 'ao486' | 'ao486_cpu';

export function isAo486Runner(id: unknown): id is Ao486Runner {
  return id === 'ao486' || id === 'ao486_cpu';
}

// Resolve old links once, before the selector or a demo picks its board.
// Explicit board names take precedence over a stale board=cpu parameter.
export function ao486RunnerId(params: URLSearchParams): Ao486Runner | undefined {
  const runner = params.get('runner');
  if (runner === 'ao486_system') return 'ao486';
  if (runner === 'ao486' && params.get('board') === 'cpu') return 'ao486_cpu';
  return isAo486Runner(runner) ? runner : undefined;
}

export function selectAo486Preset(search: string, id?: Ao486Runner) {
  const params = new URLSearchParams(search);
  if (!params.has('runner')) params.set('runner', 'ao486');
  const preset = (id ?? ao486RunnerId(params)) === 'ao486_cpu' ? ao486CpuPreset : ao486Preset;
  return params.get('startupKey') === 'off' ? { ...preset, autoStartupKey: false } : preset;
}
