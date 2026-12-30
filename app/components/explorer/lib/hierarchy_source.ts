import { hierarchyModule } from './hierarchy';
import type { ComponentNode, ExplorerStateLike, SourceBundleEntry } from './types';

export interface HierarchySource {
  language: 'Ruby' | 'Verilog' | 'SystemVerilog' | 'VHDL';
  path: string;
  text: string;
  line: number;
  name: string;
  generated?: boolean;
  reference?: boolean;
  /** Offsets bound a single declaration inside a multi-module file. */
  offset?: number;
  limit?: number;
}
export type SourceLanguage = HierarchySource['language'];

// Keep source files out of simulator snapshots. Node references are scoped
// to one elaboration, even when another board reuses the same numeric IDs.
const supplemental = new WeakMap<ComponentNode, HierarchySource[]>();
const bundleFiles = new WeakMap<SourceBundleEntry, HierarchySource[]>();

export function attachHierarchySources(node: ComponentNode, sources: HierarchySource[]) {
  supplemental.set(node, sources);
}

function escape(name: string) {
  return name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function lineAt(text: string, offset: number) {
  return text.slice(0, offset).split('\n').length;
}

export function hierarchyDefinitionText(file: HierarchySource): string {
  return file.offset != null ? file.text.slice(file.offset, file.limit) :
    file.text.split('\n').slice(file.line - 1).join('\n');
}

export function bundleDefinitions(entry: SourceBundleEntry): HierarchySource[] {
  const cached = bundleFiles.get(entry);
  if (cached) return cached;
  const files: HierarchySource[] = [];
  const ruby = entry.rhdl_source, moduleName = entry.module_name;
  if (typeof ruby === 'string' && ruby.trim()) {
    const name = entry.component_class?.split('::').at(-1) || moduleName || '';
    const offset = ruby.search(new RegExp('^[ \\t]*class[ \\t]+(?:\\w+::)*' + escape(name) + '\\b', 'm'));
    files.push({
      language: 'Ruby', name, path: entry.source_path || entry.component_class || name,
      text: ruby, line: offset >= 0 ? lineAt(ruby, offset) : 1
    });
  }
  const verilog = entry.verilog_source;
  if (typeof verilog === 'string' && verilog.trim() && moduleName) {
    const offset = verilog.search(new RegExp('^[ \\t]*module[ \\t]+' + escape(moduleName) + '\\b', 'm'));
    files.push({
      language: 'Verilog', name: moduleName, path: moduleName + '.v', generated: true,
      text: verilog, line: offset >= 0 ? lineAt(verilog, offset) : 1
    });
  }
  bundleFiles.set(entry, files);
  return files;
}

export function hierarchySources(state: ExplorerStateLike, node: ComponentNode | null): HierarchySource[] {
  const c = state.components;
  if (!node || node.kind === 'signal-group' || c.model?.nodes.get(node.id) !== node) return [];
  const module = hierarchyModule(node);
  const className = node.rawRef?.component_class;
  const entry = c.sourceBundleByModule?.get(module) ??
    (typeof className === 'string' ? c.sourceBundleByClass?.get(className) : null) ??
    (!node.parentId ? c.sourceBundle?.top : null);
  // The old inspector's "only entry" and top-level fallback can assign an
  // unrelated file to a child. A source action requires a matching definition.
  if (entry && (!entry.module_name || entry.module_name === module) &&
      (!className || !entry.component_class || entry.component_class === className)) {
    return bundleDefinitions(entry);
  }
  return supplemental.get(node) ?? [];
}

export function hasHierarchySource(state: ExplorerStateLike, node: ComponentNode | null): boolean {
  return hierarchySources(state, node).length > 0;
}

export function hierarchySource(state: ExplorerStateLike, node: ComponentNode | null, language?: SourceLanguage): HierarchySource | null {
  const files = hierarchySources(state, node);
  return (language ? files.find(f => f.language === language) : files[0]) ?? null;
}

// Match declarations, never comments. Keep newlines so the source reader
// can jump into the unchanged file with one-based HDL line numbers.
export function withoutComments(text: string, vhdl: boolean) {
  return vhdl ? text.replace(/--[^\n]*/g, comment => ' '.repeat(comment.length)) :
    text.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, comment => comment.replace(/[^\n]+/g, line => ' '.repeat(line.length)));
}

/** Resolve schematic signal links inside the owning definition. Prefer the
 * driver of an output to its declaration, falling back to the first use. */
export function hierarchySourceLine(file: HierarchySource, target?: string | number) {
  if (typeof target === 'number') {
    return Number.isInteger(target) && target > 0 && target <= file.text.trimEnd().split('\n').length
      ? target : file.line;
  }
  if (!target) return file.line;
  const body = hierarchyDefinitionText(file);
  const language = file.language;
  const code = language === 'Ruby' ? body.replace(/#[^\n]*/g, '') :
    withoutComments(body, language === 'VHDL').split(/\bendmodule\b/, 1)[0];
  const flags = language === 'VHDL' ? 'im' : 'm';
  for (const name of new Set([target, target.split('__').at(-1)!])) {
    if (!name) continue;
    const token = '(?<![\\w$])' + escape(name) + '(?![\\w$])';
    const driver = new RegExp('^[ \\t]*(?:assign\\s+)?' + token + '\\s*(?:<=|:=|=(?!=))', flags);
    const at = code.search(driver);
    if (at >= 0) return file.line - 1 + lineAt(code, at);
    const first = code.search(new RegExp(token, flags));
    if (first >= 0) return file.line - 1 + lineAt(code, first);
  }
  return file.line;
}

export function hierarchyInstance(state: ExplorerStateLike, node: ComponentNode, language?: SourceLanguage): HierarchySource | null {
  if (!node.parentId) return null;
  const definition = hierarchySource(state, node, language);
  const parent = state.components.model?.nodes.get(node.parentId);
  if (!definition || !parent) return null;
  // Verilog wrappers instantiate VHDL entities on the AO486 UARTs.
  const file = hierarchySource(state, parent, definition.language) ??
    (definition.language === 'Ruby' || definition.generated && definition.language === 'Verilog'
      ? null : hierarchySource(state, parent));
  if (!file) return null;
  // CIRCT suffixes the W1 ALU's reserved SystemVerilog instance name.
  const name = file.generated && file.name === 'sparc_exu_alu' && node.name === 'logic'
    ? 'logic_0' : escape(node.name.split('.').at(-1)!);
  const body = hierarchyDefinitionText(file);
  let position: number;
  if (file.language === 'Ruby') {
    position = body.search(new RegExp('^[ \\t]*instance[ \\t]+:' + name + '\\s*,', 'm'));
  } else if (file.language === 'VHDL') {
    const entity = '(?:entity\\s+\\w+\\.)?' + escape(definition.name);
    position = withoutComments(body, true).search(new RegExp('\\b' + name + '\\s*:\\s*' + entity + '\\b', 'i'));
  } else {
    const text = withoutComments(body, false).split(/\bendmodule\b/, 1)[0];
    // A generate loop has one instance site for all elaborated indices.
    // The AO486 board build prefixes the two RAM wrappers, while the
    // archived cache reference uses the original Quartus device names.
    const moduleName = file.path === 'rtl/cache/l2_cache.v'
      ? definition.name.replace(/^board_(altsyncram|altdpram)$/, '$1') : definition.name;
    const site = new RegExp('\\b' + escape(moduleName) + '\\b(?:\\s*#\\s*\\([^;]*?\\))?\\s+(' +
      name + ')\\s*(?:\\[[^;]*?\\]\\s*)?\\(', 'd');
    const match = site.exec(text);
    if (!match?.indices) return null;
    return { ...file, line: file.line - 1 + lineAt(text, match.indices[1][0]) };
  }
  return position < 0 ? null : { ...file, line: file.line - 1 + lineAt(body, position) };
}
