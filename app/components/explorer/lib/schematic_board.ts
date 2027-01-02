import {
  buildRenderList, updateRenderActivity,
  type RenderList, type RenderPin, type RenderWire, type SchematicBounds
} from '@circt/visualizer';
import { hierarchyBlocks, hierarchyLabel, hierarchyLevel } from './hierarchy';
import type { ComponentModel, ComponentNode } from './types';

export interface SchematicGroup {
  id: string;
  parentId: string | null;
  path: string;
  label: string;
  level: 'system' | 'micro';
  local: RenderList;
  sampled: boolean;
  children: SchematicGroup[];
  /** Instance symbol whose rectangle will contain the child circuit. */
  boxId: string;
  bounds?: SchematicBounds;
}

export interface SchematicBoard {
  root: SchematicGroup;
  groups: Map<string, SchematicGroup>;
  owners: Map<string, string>;
  list: RenderList;
  highlightedScope?: string;
}

type ElementBuilder = (model: ComponentModel, node: ComponentNode, showChildren: boolean) => unknown[];

// Child IO and parent pins are two views of the same module port. Only
// connect an explicitly named pin to its corresponding IO in that instance.
function connectInterface(local: RenderList, pins: RenderPin[]) {
  const ports = new Map(local.symbols.filter(s => s.type === 'io').map(s => [s.label, s]));
  const nets = new Map(local.nets.map(n => [n.signalName, n]));
  for (const pin of pins) {
    const port = ports.get(pin.label);
    const net = nets.get(pin.label);
    if (!port || !net || !pin.label) continue;
    const out = pin.direction === 'out';
    const wire: RenderWire = {
      id: 'interface:' + pin.id, kind: 'module-port', direction: pin.direction,
      sourceId: out ? port.id : pin.id, targetId: out ? pin.id : port.id,
      signalName: net.signalName, liveName: net.liveName, valueKey: net.valueKey,
      signalWidth: net.signalWidth, bus: net.bus, netId: net.id
    };
    local.wires.push(wire);
    local.byId.set(wire.id, wire);
  }
}

/** A module retains its local signal names and connectivity. Layout operates
 * on the nested modules. Rendering and hit testing share one flat list of
 * references to those exact same pins, wires, nets and gates. */
function* assemble(
  model: ComponentModel, rootNode: ComponentNode, build: ElementBuilder, showChildren = true
): Generator<void, SchematicBoard> {
  const groups = new Map<string, SchematicGroup>();
  const owners = new Map<string, string>();
  const list = buildRenderList([]);
  function* visit(node: ComponentNode, boxId: string, ports: RenderPin[]): Generator<void, SchematicGroup> {
    const local = buildRenderList(build(model, node, showChildren));
    const group: SchematicGroup = {
      id: node.id, parentId: node.parentId, path: node.path, label: node.pathTokens ? hierarchyLabel(node) : node.name || node.id,
      level: hierarchyLevel(model, node), boxId, local, children: [],
      sampled: local.nets.some(n => !!n.liveName) || local.pins.some(p => !!p.liveName)
    };
    groups.set(node.id, group);
    if (node !== rootNode) connectInterface(local, ports);
    const children = showChildren ? hierarchyBlocks(model, node).filter(n => n.kind !== 'signal-group') : [];
    const childIds = new Set(children.map(c => c.id));
    const boxes = new Map<string, string>();
    for (const symbol of local.symbols) {
      if (symbol.type === 'component' && symbol.componentId && childIds.has(symbol.componentId)) {
        boxes.set(symbol.componentId, symbol.id);
        continue;
      }
      list.symbols.push(symbol);
    }
    for (const wire of local.wires) {
      if (!wire.netId) {
        const endpoint = [wire.sourceId, wire.targetId].find(id => id && local.byId.get(id) &&
          (local.byId.get(id) as { type?: string }).type === 'net');
        if (endpoint) wire.netId = endpoint;
      }
    }
    list.nets.push(...local.nets);
    list.pins.push(...local.pins);
    list.wires.push(...local.wires);
    for (const [id, entry] of local.byId) list.byId.set(id, entry);
    for (const net of local.nets) owners.set(net.id, node.id);
    const terminals = new Map<string, RenderPin[]>();
    for (const pin of local.pins) {
      owners.set(pin.id, node.id);
      if (!pin.symbolId) continue;
      const pins = terminals.get(pin.symbolId) || [];
      pins.push(pin);
      terminals.set(pin.symbolId, pins);
    }
    if (groups.size % 64 === 0) yield;
    for (const child of children) {
      const box = boxes.get(child.id) || 'group:' + child.id;
      group.children.push(yield* visit(child, box, terminals.get(box) || []));
    }
    return group;
  }
  const root = yield* visit(rootNode, 'root', []);
  return { root, groups, owners, list };
}

export function buildSchematicBoard(...args: Parameters<typeof assemble>) {
  const work = assemble(...args);
  let next = work.next();
  while (!next.done) next = work.next();
  return next.value;
}

/** Keep pan, navigation and cancellation available while resolving many
 * thousands of instances. Never expose a partial render list to hit tests. */
export async function buildSchematicBoardAsync(
  model: ComponentModel, root: ComponentNode, build: ElementBuilder, children: boolean,
  resume: () => Promise<boolean>
) {
  const work = assemble(model, root, build, children);
  for (;;) {
    const next = work.next();
    if (next.done) return next.value;
    if (!await resume()) return null;
  }
}

type SampleOptions = NonNullable<Parameters<typeof updateRenderActivity>[0]>;

/** Local names repeat across instances. Apply a short name only inside its
 * owning scope. An explicit simulator name can follow a wire across scopes. */
export function updateBoardActivity(board: SchematicBoard, owner: string, options: SampleOptions) {
  const next = new Map<string, string>();
  const signal = options.highlightedSignal;
  const otherScopes = signal?.liveName ? { signalName: null, liveName: signal.liveName } : null;
  for (const group of board.groups.values()) {
    // Most internal signals on pin-only hardware cannot be sampled. Only
    // visit these scopes when setting or clearing a local wire selection.
    if (!group.sampled && !(signal && group.id === owner) && group.id !== board.highlightedScope) continue;
    const values = updateRenderActivity({
      ...options, renderList: group.local,
      highlightedSignal: group.id === owner ? signal : otherScopes
    });
    for (const [name, value] of values) next.set(name, value);
  }
  board.highlightedScope = signal ? owner : undefined;
  return next;
}
