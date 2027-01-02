import { systemComponents } from '../../ao486/system_activity';
import type { ComponentModel, ComponentNode } from './types';

export function hierarchyModule(node: ComponentNode): string {
  const raw = node.rawRef;
  return String(raw?.module_name || raw?.module || raw?.name || node.name);
}

export function isAo486Board(node: ComponentNode): boolean {
  return !node.parentId && node.rawRef?.module_name === 'system' &&
    Array.isArray(node.rawRef.instances) && node.rawRef.instances.some(entry => entry?.module_name === 'ao486');
}

// Layout preferences only order existing instances. Unknown units, including
// optional build-specific instrumentation, are always kept on the sheet.
const order = new Map<string, readonly string[]>([
  ['OpenSPARCT1', ['sparc', 'ccx', 'dram', 'ctu', 'sctag', 'scdata']],
  ['t2', ['spc', 'ccx', 'spc2wbm']],
  ['ao486', ['pipeline', 'memory', 'global_regs', 'exception']],
  ['pipeline', ['fetch', 'decode', 'microcode', 'read', 'execute', 'write']],
  ['execute', ['execute_shift', 'execute_multiply', 'execute_divide', 'execute_offset', 'execute_commands']],
  ['memory', ['prefetch_fifo', 'icache', 'tlb', 'avalon_mem']]
]);
const deviceNames = systemComponents.map(({ id }) => String(id));
const titles = new Map([
  ['ao486', 'AO486 CPU'], ['global_regs_inst', 'Global registers'], ['exception_inst', 'Exceptions'],
  ['execute_shift_inst', 'Shift'], ['execute_multiply_inst', 'Multiply'], ['execute_divide_inst', 'Divide'],
  ['execute_offset_inst', 'Offset'], ['execute_commands_inst', 'Commands'], ['write_inst', 'Writeback'],
  ['icache_inst', 'I-cache'], ['avalon_mem_inst', 'Avalon'], ['prefetch_fifo_inst', 'Prefetch FIFO'],
  ['cpu_cpu', '8-bit CPU'], ['mos6502_cpu', 'MOS 6502'], ['apple2_apple2', 'Apple II'],
  ['game_boy_gameboy', 'Game Boy'], ['riscv_cpu', 'RISC-V'], ['riscv_pipelined_cpu', 'RISC-V pipeline'],
  ['OpenSPARCT1', 'OpenSPARC T1'], ['BoomTile', 'BOOM tile'], ['tlMasterXbar', 'TileLink crossbar'],
  ['u_partition_c', 'Convolution input'], ['u_NV_NVDLA_cdma', 'Convolution DMA'],
  ['u_partition_p', 'Output processing'], ['u_NV_NVDLA_sdp', 'Single data processor'],
  ['u_partition_ma', 'Multiply array A'], ['u_partition_mb', 'Multiply array B'],
  ['u_partition_a', 'Accumulator'], ['NV_nvdla', 'NVDLA'], ['u_partition_o', 'I/O partition'], ['u_NV_NVDLA_csb_master', 'CSB master'],
  ['u_NV_NVDLA_mcif', 'Memory interface'], ['u_NV_NVDLA_glb', 'Global interrupts'],
  ['s1_top', 'SPARC64'], ['sparc_0', 'SPARC 0'], ['sparc_1', 'SPARC 1'], ['os2wb_inst', 'Wishbone bridge']
]);
const acronyms = new Set('cpu alu tlb pc sp ir io ram rom fifo dma fpu csr if id ex mem wb exu ifu ffu tlu lsu spu ecc irf pcx cpx'.split(' '));

export function hierarchyLabel(node: ComponentNode): string {
  if (isAo486Board(node)) return 'AO486 board';
  if (titles.has(node.name)) return titles.get(node.name)!;
  if (!node.parentId && node.name === 'a2owb') return 'IBM A2O';
  if (!node.parentId && node.name === 't2') return 'OpenSPARC T2';
  if (node.pathTokens.length === 1 && node.rawRef?.module_name) {
    if (node.name === 'c0' && hierarchyModule(node) === 'c') return 'POWER core';
    if (hierarchyModule(node) === 'a2l2wb') return 'Wishbone bridge';
    if (hierarchyModule(node) === 'spc') return 'SPARC core';
    if (hierarchyModule(node) === 'sparc' && /^sparc\d+$/.test(node.name)) return 'SPARC ' + node.name.slice(5);
    const device = systemComponents.find(d => d.path === node.path);
    const module = node.path === 'cache' ? 'l2_cache' : node.path.replace(/^(uart|ide)\d$/, '$1');
    if (device && hierarchyModule(node) === module) return device.label;
  }
  const words = node.name.replace(/_inst$/, '').split('_').map(word => acronyms.has(word) ? word.toUpperCase() : word);
  const label = words.join(' ');
  return (label[0]?.toUpperCase() || '') + label.slice(1);
}

export function hierarchyLevel(model: ComponentModel, node: ComponentNode): 'system' | 'micro' {
  if (!node.parentId) return 'system';
  const root = model.nodes.get(node.parentId);
  return root && root.id === model.rootId && !/^(?:ao486|cpu_cpu|mos6502_cpu|riscv_(?:pipelined_)?cpu)$/.test(root.name)
    ? 'system' : 'micro';
}

export function hierarchyBlocks(model: ComponentModel, node: ComponentNode): ComponentNode[] {
  const children = node.children.map(id => model.nodes.get(id)).filter((n): n is ComponentNode => !!n);
  const board = isAo486Board(node);
  const sequence = board ? deviceNames : order.get(hierarchyModule(node));
  if (!sequence) return children;
  function rank(child: ComponentNode) {
    const index = sequence!.indexOf(board ? child.name : hierarchyModule(child));
    return index === -1 ? sequence!.length : index;
  }
  return children.sort((a, b) => rank(a) - rank(b));
}

export function hierarchyPath(model: ComponentModel, node: ComponentNode): ComponentNode[] {
  const path = [node];
  let parent = node.parentId;
  while (parent) {
    const item = model.nodes.get(parent);
    if (!item) break;
    path.unshift(item);
    parent = item.parentId;
  }
  return path;
}

export function hierarchyTotals(model: ComponentModel) {
  const modules = new Set<string>();
  let instances = 0;
  for (const node of model.nodes.values()) {
    if (node.kind === 'signal-group') continue;
    modules.add(hierarchyModule(node));
    instances++;
  }
  return { instances, modules: modules.size };
}

export function hierarchySearch(model: ComponentModel, value: string): ComponentNode[] {
  const query = value.trim().toLowerCase();
  const exact: ComponentNode[] = [], primary: ComponentNode[] = [], other: ComponentNode[] = [];
  for (const node of model.nodes.values()) {
    if (node.kind === 'signal-group') continue;
    const names = [node.name, hierarchyLabel(node), hierarchyModule(node)].map(s => s.toLowerCase());
    const path = node.path.toLowerCase();
    if (names.includes(query) || path === query) exact.push(node);
    else if (names.some(s => s.includes(query))) primary.push(node);
    else if (path.includes(query) ||
               node.signals.some(s => s.fullName.toLowerCase().includes(query))) {
      other.push(node);
    }
  }
  return exact.concat(primary, other);
}
