import type { ComponentModel, ComponentNode } from './types';

// The board's memory and peripherals may be implemented in the host. In
// that case show the real interface in the hardware, never an invented chip.
type Destination = readonly [path: string, signal?: string];
const targets: Record<string, Record<string, Destination>> = {
  apple2: {
    cpu: ['cpu'], input: ['keyboard'], display: ['video_gen'], sound: ['speaker_toggle'],
    memory: ['top', 'ram_addr'], bus: ['top', 'cpu_addr']
  },
  gameboy: {
    cpu: ['gb_core.cpu'], memory: ['top', 'ext_bus_addr'], input: ['top', 'joystick'],
    display: ['gb_core.video_unit'], sound: ['gb_core.audio_unit'], bus: ['top', 'cart_do']
  },
  cpu: {
    cpu: ['top'], memory: ['top', 'mem_addr'], input: ['top', 'mem_data_in'],
    display: ['top', 'mem_data_out'], bus: ['top', 'mem_data_out']
  },
  mos6502: {
    cpu: ['top'], memory: ['top', 'addr'], input: ['top', 'data_in'],
    display: ['top', 'data_out'], bus: ['top', 'data_out']
  },
  riscv: {
    cpu: ['top'], memory: ['top', 'data_addr'], input: ['top', 'data_rdata'],
    display: ['top', 'data_wdata'], bus: ['top', 'data_wdata']
  }
};

function destination(model: unknown, runner: string, target: string) {
  const hierarchy = model as ComponentModel | null;
  if (!hierarchy?.rootId || !(hierarchy.nodes instanceof Map)) return null;
  const root = hierarchy.nodes.get(hierarchy.rootId);
  if (!root) return null;
  const board = runner === 'riscv_linux' ? 'riscv' : runner;
  const pins = Object.hasOwn(targets, board) ? targets[board] : undefined;
  const [path, name] = pins && Object.hasOwn(pins, target) ? pins[target] : [target];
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
export function resolveSystemFocus(model: unknown, runner: string, target: string): string | null {
  return destination(model, runner, target)?.node.id ?? null;
}

/** Call after refreshing the explorer and before opening its schematic. */
export function focusSystemComponent(
  components: { model: unknown; graphHighlightedSignal?: unknown; graphSelectedId?: string | null },
  runner: string,
  target: string,
  setGraphFocus: (id: string, showChildren: boolean) => void
): boolean {
  const result = destination(components.model, runner, target);
  if (!result) return false;
  const { node, signal } = result;
  setGraphFocus(node.id, true);
  components.graphSelectedId = null;
  components.graphHighlightedSignal = signal
    ? { signalName: signal.name, liveName: signal.liveName, centerOnOpen: true }
    : null;
  return true;
}
