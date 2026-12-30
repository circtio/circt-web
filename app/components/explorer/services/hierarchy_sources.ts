import { hierarchyModule, isAo486Board } from '../lib/hierarchy';
import {
  attachHierarchySources, withoutComments, type HierarchySource
} from '../lib/hierarchy_source';
import type { ComponentModel, ExplorerStateLike } from '../lib/types';

const requests = new WeakMap<ComponentModel, Promise<void>>();
type ReadAsset = (path: string) => Promise<Response>;

// The two versioned HDL archives already ship with the simulator. Read
// regular files in memory only, from the same archive users can download.
async function indexArchive(response: Response) {
  if (!response.ok || !response.body) throw new Error('HDL archive unavailable');
  const unpacked = response.body.pipeThrough(new DecompressionStream('gzip'));
  const bytes = new Uint8Array(await new Response(unpacked).arrayBuffer());
  const decoder = new TextDecoder();
  const definitions = new Map<string, HierarchySource[]>();
  function add(key: string, file: HierarchySource) {
    const files = definitions.get(key) || [];
    const old = files.findIndex(f => f.language === file.language);
    if (old === -1) files.push(file);
    else if (file.generated || files[old].reference) files[old] = file;
    definitions.set(key, files);
  }
  function field(offset: number, length: number) {
    return decoder.decode(bytes.subarray(offset, offset + length)).split('\0', 1)[0];
  }
  for (let base = 0; base + 512 <= bytes.length && bytes[base];) {
    const start = base + 512;
    const size = Number.parseInt(field(base + 124, 12), 8);
    if (!Number.isFinite(size) || size < 0 || start + size > bytes.length) throw new Error('Invalid HDL archive');
    const filename = field(base, 100);
    const prefix = field(base + 345, 155);
    const type = bytes[base + 156];
    base = start + Math.ceil(size / 512) * 512;
    if (type && type !== 48) continue;
    const fullPath = prefix ? prefix + '/' + filename : filename;
    const path = fullPath.replace(/^(?:ao486-system\/(?:reference\/)?|sparc64\/)/, '');
    const ruby = path.match(/(?:^|\/)raised\/(?:[^/]+\/)*(\w+)\.rb$/);
    if (ruby) {
      // Raised files have one class per actual module. The file stem
      // preserves the elaborated name, including parameter specializations.
      const text = field(start, size);
      const declaration = /^class\s+(\w+)\s*</m.exec(text);
      if (declaration) add(ruby[1], {
        language: 'Ruby', name: declaration[1], path, text,
        line: text.slice(0, declaration.index).split('\n').length, offset: declaration.index
      });
      continue;
    }
    if (!/\.(?:v|sv|vhd|vhdl)$/i.test(path)) continue;
    const text = field(start, size);
    const vhdl = /\.vhdl?$/i.test(path);
    const language = vhdl ? 'VHDL' : path.endsWith('.sv') ? 'SystemVerilog' : 'Verilog';
    const generated = path === 'derived/ao486.sv' || path === 'rtl/s1_top.sv';
    const reference = path.startsWith('inputs/') || fullPath.startsWith('ao486-system/reference/');
    const declarations = vhdl ? /\bentity\s+(\w+)\s+is\b/gi : /\bmodule\s+(\w+)/g;
    const code = withoutComments(text, vhdl);
    // A generated core can contain hundreds of modules in the same file.
    // Visit each line once and share its text across repeated instances.
    let cursor = 0, line = 1;
    for (const match of code.matchAll(declarations)) {
      const name = match[1], offset = match.index;
      line += code.slice(cursor, offset).split('\n').length - 1;
      cursor = offset;
      const end = vhdl ? -1 : code.indexOf('endmodule', offset);
      const limit = end >= 0 ? end + 'endmodule'.length : undefined;
      add(vhdl ? name.toLowerCase() : name, { language, name, path, text, line, offset, limit, generated, reference });
    }
  }
  const rank = (f: HierarchySource) => f.generated ? 0 : f.language === 'Ruby' ? 1 : 2;
  for (const files of definitions.values()) files.sort((a, b) => rank(a) - rank(b));
  return definitions;
}

async function readSources(model: ComponentModel, runner: string, read: ReadAsset) {
  const root = model.rootId && model.nodes.get(model.rootId);
  if (!root) return;
  const ao486 = runner === 'ao486' && isAo486Board(root) || runner === 'ao486_cpu' && root.name === 'ao486';
  if (!ao486 && !(runner === 'sparc64' && root.name === 's1_top')) return;
  const path = ao486 ? './assets/ao486/system_source.tar.gz' : './assets/sparc64/source.tar.gz';
  const definitions = await indexArchive(await read(path));
  for (const node of model.nodes.values()) {
    const name = hierarchyModule(node);
    let files = definitions.get(name);
    // GHDL specializes the VHDL UART by generic arguments and prefixes
    // the second build for the MPU. VHDL identifiers are case-insensitive.
    if (!files && ao486 && /^(?:mpu_)?gh_/.test(name)) {
      let entity = name.replace(/^mpu_/, '').toLowerCase();
      while (!files) {
        files = definitions.get(entity);
        if (!/_\d+$/.test(entity)) break;
        entity = entity.replace(/_\d+$/, '');
      }
    }
    if (files) attachHierarchySources(node, files);
  }
}

/** Lazy and non-blocking. A missing optional bundle cannot stop simulation. */
export function loadHierarchySources(state: ExplorerStateLike, read: ReadAsset = globalThis.fetch) {
  const model = state.components.model;
  if (!model) return Promise.resolve();
  let task = requests.get(model);
  if (!task) {
    task = readSources(model, String(state.runnerPreset), read).catch(() => {});
    requests.set(model, task);
  }
  return task;
}
