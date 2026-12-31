// Variant indices are the only parameters accepted by the compiled boards.
// Each module contains the program, reset logic and device model.
export const experiments = {
  sparc_t2: {
    label: 'OpenSPARC T2', demo: 'strands', default: 2,
    variants: [
      { id: 'same', label: '0 + 1', description: 'Two strands in group A' },
      { id: 'split', label: '0 + 4', description: 'One strand in each group' },
      { id: 'all', label: 'All eight', description: 'Four strands in each group' }
    ],
    batch: 4, watch: ['pick', 'picked', 'dual_picks', 'drawn', 'inverted', 'stores'],
    memory: { addressSpace: 8192, dumpStart: 0x1000, dumpLength: 128 }
  },
  a2o: {
    label: 'IBM A2O', demo: 'chains', default: 1,
    variants: [
      { id: 'serial', label: 'One chain', description: 'Each multiply depends on the last' },
      { id: 'split', label: 'Four chains', description: 'Each register holds a separate product' }
    ],
    batch: 8, watch: ['pc', 'completion_mask', 'multiplies', 'span', 'result', 'check'],
    memory: { addressSpace: 16384, dumpStart: 0x1000, dumpLength: 68 }
  },
  boom: {
    label: 'SonicBOOM v3', demo: 'pixels', default: 2,
    variants: [
      { id: 'alternating', label: 'Alternating', description: 'Every other pixel is lit' },
      { id: 'grouped', label: 'Grouped', description: 'The first sixteen pixels are lit' },
      { id: 'mixed', label: 'Mixed', description: 'Sixteen lit pixels in an irregular pattern' }
    ],
    batch: 4, watch: ['commits', 'pixels', 'ones', 'recoveries', 'result', 'check'],
    memory: { addressSpace: 0x100000000, dumpStart: 0x10020000, dumpLength: 8 }
  },
  sparc_t1: {
    label: 'OpenSPARC T1', demo: 'barrier', default: 0,
    variants: [{ id: 'chip8', label: '32 strands', description: 'Eight cores with four strands each' }],
    batch: 4, watch: ['arrived', 'left', 'stores', 'good', 'barrier', 'checked'],
    memory: { addressSpace: 256, dumpStart: 0, dumpLength: 129 }
  },
  nvdla: {
    label: 'NVIDIA NVDLA', demo: 'filters', default: 1,
    variants: [
      { id: 'identity', label: 'Identity', description: 'Copy the center pixel' },
      { id: 'edges', label: 'Edges', description: 'Subtract all eight neighbors from eight times the center' },
      { id: 'sharpen', label: 'Sharpen', description: 'Boost the center and subtract four neighbors' }
    ],
    batch: 64, watch: ['csb_writes', 'reads', 'writes', 'last_write', 'checked', 'irq'],
    memory: { addressSpace: 0xa00, dumpStart: 0x800, dumpLength: 128 }
  }
} as const;
export type Processor = keyof typeof experiments;
export const processorIds = Object.keys(experiments) as Processor[];

export function isProcessor(id: unknown): id is Processor {
  return typeof id === 'string' && Object.hasOwn(experiments, id);
}

export function processorId(id: string | null) {
  if (id === 'sparc-t1') return 'sparc_t1';
  if (id === 'sparc-t2') return 'sparc_t2';
  return isProcessor(id) ? id : undefined;
}

export function variantIndex(id: Processor, params: URLSearchParams) {
  const experiment = experiments[id];
  const variant = params.get('variant');
  const index = processorId(params.get('runner')) === id
    ? experiment.variants.findIndex(item => item.id === variant) : -1;
  return index < 0 ? experiment.default : index;
}
