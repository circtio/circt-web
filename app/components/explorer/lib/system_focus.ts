import type { ComponentModel, ComponentNode } from './types';

// The board's memory and peripherals may be implemented in the host. In
// that case show the real interface in the hardware, never an invented chip.
type FocusSample = { label: string; operation: 'read' | 'write' | null };
type Destination = readonly [path: string, signal?: string | { read: string; write: string }];
const targets: Record<string, Record<string, Destination>> = {
  apple2: {
    cpu: ['cpu'], input: ['keyboard'], display: ['video_gen'], sound: ['speaker_toggle'],
    memory: ['top', 'ram_addr'], bus: ['top', { read: 'ram_do', write: 'd' }]
  },
  gameboy: {
    cpu: ['gb_core.cpu'], memory: ['top', 'ext_bus_addr'], input: ['top', 'joystick'],
    display: ['gb_core.video_unit'], sound: ['gb_core.audio_unit'], bus: ['top', { read: 'cart_do', write: 'cart_di' }]
  },
  cpu: {
    cpu: ['top'], memory: ['top', 'mem_addr'], input: ['top', 'mem_data_in'],
    display: ['top', 'mem_data_out'], bus: ['top', { read: 'mem_data_in', write: 'mem_data_out' }]
  },
  mos6502: {
    cpu: ['top'], memory: ['top', 'addr'], input: ['top', 'data_in'],
    display: ['top', 'data_out'], bus: ['top', { read: 'data_in', write: 'data_out' }]
  },
  sparc64: {
    cpu: ['sparc_0'], cpu1: ['sparc_1'], bus: ['os2wb_inst', 'wb_ack'],
    memory: ['top', 'wbm_addr_o'], display: ['top', 'wbm_we_o']
  },
  // T1 and T2 board-wide totals stay at the top level. They span
  // multiple cores or bridges, so no single instance owns the sample.
  sparc_t2: { cpu: ['spc'], input: ['spc'], bus: ['spc.pku'] },
  a2o: {
    cpu: ['c0'], input: ['c0'], memory: ['n0'], bus: ['n0'], display: ['n0']
  },
  boom: {
    cpu: ['core'], input: ['core'], memory: ['tlMasterXbar'], bus: ['tlMasterXbar'], display: ['tlMasterXbar']
  },
  nvdla: {
    cpu: ['u_partition_o.u_NV_NVDLA_csb_master'], input: ['u_partition_o'],
    memory: ['u_partition_o.u_NV_NVDLA_mcif'], bus: ['u_partition_o.u_NV_NVDLA_mcif'], display: ['u_partition_o']
  },
  ao486: {
    cpu: ['top', 'trace_wr_eip'], memory: ['top', 'avm_address'], input: ['top', 'io_read_data'],
    display: ['top', 'avm_writedata'], floppy: ['top', 'io_write_address']
  },
  ao486_system: {
    cpu: ['ao486', 'avm_address'], memory: ['cache', 'CPU_ADDR'], input: ['ps2', 'ps2_kbclk'],
    display: ['vga', 'vga_horiz_sync'], floppy: ['floppy', 'dma_req'],
    ao486: ['ao486', 'avm_address'], cache: ['cache', 'CPU_ADDR'], ddr: ['top', 'DDRAM_ADDR'],
    iobus: ['iobus', 'bus_address'], dma: ['dma', 'dma_2_ack'], pic: ['pic', 'interrupt_do'],
    pit: ['pit', 'irq'], rtc: ['rtc', 'irq'], vga: ['vga', 'vga_horiz_sync'],
    ide0: ['ide0', 'io_read'], ide1: ['ide1', 'io_read'], ps2: ['ps2', 'ps2_kbclk'],
    joystick: ['joystick', 'read'], sound: ['sound', 'sb_cs'], mpu: ['mpu', 'cs'],
    uart1: ['uart1', 'cs'], uart2: ['uart2', 'cs']
  },
  riscv: {
    cpu: ['top'], memory: ['top', 'data_addr'], input: ['top', 'data_rdata'],
    display: ['top', 'data_wdata'], bus: ['top', { read: 'data_rdata', write: 'data_wdata' }]
  }
};

export function systemDestination(model: unknown, runner: string, target: string, sample?: FocusSample) {
  const hierarchy = model as ComponentModel | null;
  if (!hierarchy?.rootId || !(hierarchy.nodes instanceof Map)) return null;
  const root = hierarchy.nodes.get(hierarchy.rootId);
  if (!root) return null;
  // A representative register or port may belong to a nested module.
  // Resolve it by simulator name, independent of explorer sorting.
  if (runner === 'generic' && sample?.label) {
    for (const node of hierarchy.nodes.values()) {
      const signal = node.signals.find(s => s.liveName === sample.label);
      if (signal) return { node, signal };
    }
  }
  const board = runner === 'riscv_linux' || runner === 'riscv_pipeline' ? 'riscv'
    : runner === 'ao486' && root.name === 'system' ? 'ao486_system'
    : runner === 'ao486_cpu' ? 'ao486' : runner;
  const pins = Object.hasOwn(targets, board) ? targets[board] : undefined;
  const [path, pin] = runner === 'riscv_pipeline' && target === 'cpu' ? ['pc_reg', 'pc']
    : pins && Object.hasOwn(pins, target) ? pins[target] : [target];
  const name = typeof pin === 'object' ? pin[sample?.operation ?? 'write'] : pin;
  let node: ComponentNode = root;
  if (path !== 'top') {
    for (const candidate of hierarchy.nodes.values()) {
      if (candidate.path === path) {
        node = candidate;
        break;
      }
    }
  }
  let signal = name && node.signals.find(s => s.name === name);
  if (runner === 'generic' && node === root) {
    if (target === 'input' || target === 'inputs') {
      signal = root.signals.find(s => s.direction === 'in' || s.direction === 'input');
    } else if (target === 'display' || target === 'outputs') {
      signal = root.signals.find(s => s.direction === 'out' || s.direction === 'output');
    } else if (target === 'cpu' || target === 'internals') {
      if (root.children.length) node = hierarchy.nodes.get(root.children[0]) || root;
      else signal = root.signals.find(s => !s.direction && s.kind !== 'ports');
    }
  }
  return { node, signal };
}

/** Resolve against the loaded model. Node IDs change on a reload. */
export function resolveSystemFocus(model: unknown, runner: string, target: string, sample?: FocusSample): string | null {
  return systemDestination(model, runner, target, sample)?.node.id ?? null;
}

/** Call after refreshing the explorer and before opening its schematic. */
export function focusSystemComponent(
  components: { model: unknown; graphHighlightedSignal?: unknown; graphSelectedId?: string | null },
  runner: string,
  target: string,
  setGraphFocus: (id: string, showChildren: boolean) => void,
  sample?: FocusSample
): boolean {
  const result = systemDestination(components.model, runner, target, sample);
  if (!result) return false;
  const { node, signal } = result;
  setGraphFocus(node.id, true);
  components.graphSelectedId = null;
  components.graphHighlightedSignal = signal
    ? { signalName: signal.name, liveName: signal.liveName, centerOnOpen: true }
    : null;
  return true;
}
