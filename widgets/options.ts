import { demos, isDemo, isPreset, isView, presets, titles, type Demo, type View } from './protocol';
import names from './models/probe_names.json';

export const MAX_PROBES = 8;

export interface EmbedOptions {
  view?: View;
  preset?: string;
  inputs?: string;
  probes?: string;
  probe?: string;
}

// Standalone iframes cannot follow the element's ResizeObserver. Allow for
// touch controls, all three inspector views and the assertion output. Some
// displays are tallest at full width, others just before a layout change.
// Fixed frames must also fit an expanded 8-channel capture at phone widths.
export const MAX_FRAME_HEIGHT = 2700;
type Heights = readonly [compact: number, inspect: number];
const frameHeights: Record<Demo, Heights> = {
  adder: [650, 1280], gates: [530, 1200], counter: [660, 1200],
  register: [470, 1120], alu: [490, 1100], ram: [480, 1120],
  pipeline: [470, 1100], cpu: [480, 1240], mos6502: [600, 1360],
  apple2: [750, 1480], riscv: [900, 1640], gameboy: [720, 1500]
};
const presetHeights: Partial<Record<Demo, Record<string, Heights>>> = {
  cpu: { hash: [750, 1400], x: [750, 1400] },
  apple2: { keyboard: [540, 1200] },
  riscv: { store: [710, 1380] },
  gameboy: { fetch: [640, 1360], stripes: [910, 1620] }
};

type Range = [minimum: number, maximum: number, initial: number];
const bit: Range = [0,1,0], one: Range = [0,1,1];
const ranges: Partial<Record<Demo, Record<string, Range>>> = {
  adder: { a: one, b: bit, cin: one },
  gates: { a: one, b: bit },
  register: { d: [0,255,42], en: one, rst: bit },
  ram: { addr: [0,255,16], din: [0,255,65], we: one },
  alu: { a: [0,255,127], b: [0,255,1], cin: bit, op: [0,15,0] },
  pipeline: { example: [0,4,0] },
  cpu: { lhs: [0,255,5], rhs: [0,255,3] },
  mos6502: { pointer: [254,255,255] },
  riscv: { lhs: [-2048,2047,-1], rhs: [-2048,2047,1], bit13: bit }
};

export const catalog = demos.map(demo => ({
  demo, title: titles[demo], height: frameHeight(demo), presets: presets[demo] ?? {},
  inputs: ranges[demo] ?? {}, probes: names[demo]
}));

/** Optional, comma-separated decimal pin settings. Unknown or repeated pins
 * reject the entire list so a partially configured experiment cannot run. */
export function parseInputs(demo: Demo, raw = ''): Record<string, number> | null {
  const result: Record<string, number> = {};
  if (!raw) return result;
  const allowed = ranges[demo];
  if (!allowed || raw.length > 128) return null;
  for (const pair of raw.split(',')) {
    const match = /^([a-z][a-z0-9_]*)=(-?\d+)$/.exec(pair);
    if (!match || !Object.hasOwn(allowed, match[1]) || Object.hasOwn(result, match[1])) return null;
    const [, pin, n] = match;
    const [min,max] = allowed[pin];
    if (+n < min || +n > max) return null;
    result[pin] = +n;
  }
  return result;
}

// A probe is an exported pin, never an arbitrary expression or a DOM selector.
// A missing list uses the program defaults. Fixed gate and adder diagrams
// cannot omit individual connections to their symbols.
function validProbes(demo: Demo, view: View, probes: string, probe: string) {
  if (!probes && !probe) return true;
  if (view !== 'inspect' || probes.length > 256 || (probe && !names[demo].includes(probe))) return false;
  if (!probes) return true;
  const group = probes.split(',');
  if (group.length > MAX_PROBES || new Set(group).size !== group.length ||
      (probe && !group.includes(probe)) || !group.every(id => names[demo].includes(id))) return false;
  if (demo === 'gates') return /^a,(?:not_out|b,(?:and|or|xor|nand|nor)_out)$/.test(probes);
  return demo !== 'adder' && demo !== 'counter';
}

export function validOptions(demo: Demo, { view = 'compact', preset = '', inputs = '', probes = '', probe = '' }: EmbedOptions) {
  return isDemo(demo) && isView(demo, view) && isPreset(demo, preset) &&
    !(view === 'cutaway' && preset) && !(demo === 'cpu' && preset && inputs) &&
    parseInputs(demo, inputs) !== null && validProbes(demo, view, probes, probe);
}

export function frameHeight(demo: Demo, view: View = 'compact', preset = '') {
  if (view === 'cutaway') return 650;
  const heights = presetHeights[demo]?.[preset] ?? frameHeights[demo];
  // Leave room for a marked comparison, a failed assertion and the longest
  // Ruby excerpt. The custom element instead tracks its exact content height.
  if (view === 'compact') return heights[0];
  const extra = demo === 'adder' || demo === 'gates' ? 0 :
    ['counter','register','ram','alu'].includes(demo) ? 510 : 820;
  return Math.min(heights[1] + 210 + extra, MAX_FRAME_HEIGHT);
}

/** The dashboard and in-frame share dialog use the same versioned markup. */
export function embedCode(base: string, demo: Demo, options: EmbedOptions = {}, mode = 'element'): string {
  if (!validOptions(demo, options) || /["<>]/.test(base)) throw new RangeError('Invalid embed options');
  const { view = 'compact', preset, inputs, probes, probe } = options;
  const attrs: Record<string, string> = { demo };
  if (view !== 'compact') attrs.view = view;
  if (preset) attrs.preset = preset;
  if (inputs) attrs.inputs = inputs;
  if (probes) attrs.probes = probes;
  if (probe) attrs.probe = probe;
  if (mode === 'iframe') {
    const search = new URLSearchParams(attrs).toString().replaceAll('&', '&amp;');
    return `<iframe src="${base}index.html?${search}"
  title="${titles[demo]} simulator" loading="lazy"
  width="100%" height="${frameHeight(demo, view, preset)}"
  style="border:0" allow="clipboard-write"></iframe>`;
  }
  const attributes = Object.entries(attrs).map(([k,v]) => k + '="' + v + '"').join(' ');
  return `<script type="module" src="${base}embed.js"></script>
<circt-widget ${attributes}></circt-widget>`;
}
