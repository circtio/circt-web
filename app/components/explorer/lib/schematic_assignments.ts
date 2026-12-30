import type { ComponentNode, ExplorerStateLike } from './types';
import { hierarchyDefinitionText, hierarchySource, withoutComments, type HierarchySource } from './hierarchy_source';

interface Assignment {
  target: string;
  inputs: string[];
  mux: boolean;
}

const cache = new WeakMap<HierarchySource, { assignments: Assignment[]; widths: Map<string, number> }>();
const empty = { assignments: [] as Assignment[], widths: new Map<string, number>() };

export function moduleAssignments(state: ExplorerStateLike, node: ComponentNode) {
  if (Array.isArray(node.rawRef?.assigns) && node.rawRef.assigns.length) return empty;
  return sourceAssignments(hierarchySource(state, node, 'SystemVerilog') ?? hierarchySource(state, node, 'Verilog'));
}

/**
 * Structural Verilator exports describe instance connections. Supplement
 * them with the explicit whole-net continuous assignments in the matching
 * HDL definition. Do not elaborate generate blocks, choose a preprocessor
 * branch or infer drivers from procedural code. These are dependencies,
 * never a source of simulation values.
 */
export function sourceAssignments(source: HierarchySource | null) {
  if (!source || !(source.language === 'SystemVerilog' || source.language === 'Verilog' && !source.generated)) return empty;
  const cached = cache.get(source);
  if (cached) return cached;
  const assignments: Assignment[] = [];
  const widths = new Map<string, number>();
  const result = { assignments, widths };
  cache.set(source, result);
  const text = hierarchyDefinitionText(source);
  const definition = withoutComments(text, false).split(/\bendmodule\b/, 1)[0]
    .replace(/"[^"\n]*"|\bgenerate\b[\s\S]*?\bendgenerate\b/g, '');
  if (definition.match(/^\s*module\s+(\w+)/)?.[1] !== source.name) return result;
  const declarations = /\b(?:input|output|inout|wire|reg|logic)\s+(?:(?:wire|reg|logic|signed|unsigned)\s+)*(?:\[\s*(\d+)\s*:\s*(\d+)\s*\]\s*)?([a-zA-Z_]\w*)\b/g;
  const ambiguous = new Set<string>();
  for (const [, high, low, name] of definition.matchAll(declarations)) {
    const width = high === undefined ? 1 : Math.abs(Number(high) - Number(low)) + 1;
    if (widths.has(name) && widths.get(name) !== width) ambiguous.add(name);
    widths.set(name, width);
  }
  for (const name of ambiguous) widths.delete(name);

  let depth = 0;
  const body = definition.split('\n').map(line => {
    if (/^\s*`ifn?def\b/.test(line)) depth++;
    if (/^\s*`endif\b/.test(line)) depth = Math.max(0, depth - 1);
    return depth || /^\s*`/.test(line) ? '' : line;
  }).join('\n');
  const drivers = new Map<string, string>();
  for (const [, target, expr] of body.matchAll(/(?:^|[;\n])\s*(?:assign\s+|wire\s+(?:signed\s+)?(?:\[\s*\d+\s*:\s*\d+\s*\]\s*)?)(\w+)\s*=\s*([^;]+)(?=;)/g)) {
    if (widths.has(target)) drivers.set(target, drivers.has(target) ? '' : expr);
  }
  for (const [target, expr] of drivers) {
    if (!expr || /[.`]/.test(expr)) continue;
    const names = expr.match(/\b[a-zA-Z_]\w*\b/g) || [];
    const inputs = [...new Set(names.filter(name => widths.has(name)))];
    assignments.push({ target, inputs, mux: expr.includes('?') });
  }
  return result;
}
