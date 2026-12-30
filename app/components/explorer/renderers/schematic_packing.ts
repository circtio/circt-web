import type { RenderPin, RenderPoint, RenderSymbol, RenderWire } from '@circt/visualizer';
import type { SchematicBoard, SchematicGroup } from '../lib/schematic_board';

interface Size { width: number; height: number }
interface Block extends Size, RenderPoint {
  group: SchematicGroup;
  local: Size;
  children: Block[];
  gap: number;
  rows?: boolean;
}

function at(symbol: RenderSymbol, x: number, y: number, width: number, height: number) {
  Object.assign(symbol, { x, y, width, height });
}
function side(part: RenderSymbol, sign: number) {
  return { x: part.x! + sign * part.width! / 2, y: part.y! };
}
function route(a: RenderPoint, b: RenderPoint, x = (a.x + b.x) / 2): RenderPoint[] {
  if (a.y === b.y) return [a, b];
  return [a, { x, y: a.y }, { x, y: b.y }, b];
}

// Structural exports have ports and direct assignments but no placed gates.
// Use one row per real net with a separate channel for assignment inputs.
// Repeated hardware needs linear work, even for thousands of interface pins.
function placeRows({ local }: SchematicGroup): Size {
  const outputs = new Map<string, RenderPin[]>();
  const io = new Map<string, RenderSymbol>();
  const logic = new Map<string, RenderSymbol>();
  const focus = local.symbols.find(s => s.type === 'focus')!;
  for (const w of local.wires) {
    const id = w.netId!;
    const other = w.sourceId === id ? w.targetId! : w.sourceId!;
    const part = local.byId.get(other) as RenderSymbol;
    if (w.kind === 'io-port') io.set(id, part);
    if (w.kind === 'assign-target') logic.set(id, part);
    if (w.kind !== 'child-port') continue;
    const pins = outputs.get(id) || [];
    pins.push(part);
    outputs.set(id, pins);
  }
  const channel = logic.size ? Math.min(280, 108 + logic.size * 3) : 66;
  const netX = 62 + (io.size ? 218 : 0) + (logic.size ? 260 : 0) + channel;
  const stride = Math.max(416, netX + 276);
  const rows = local.nets.map(net => {
    const pins = outputs.get(net.id) || [];
    const port = io.get(net.id), op = logic.get(net.id);
    const height = Math.max(port && op ? 110 : 58, 16 + pins.length * 12);
    return { net, pins, port, op, height };
  });
  const total = rows.reduce((sum, row) => sum + row.height, 0);
  const columns = Math.max(1, Math.round(Math.sqrt(1.35 * total / stride)));
  const laneSpace = columns > 1 ? 80 + 16 * columns : 0;
  const width = columns * stride;
  at(focus, width / 2, 30, Math.min(width - 20, 300), 48);
  const firstY = 72 + laneSpace;
  const rowBudget = Math.max(total / columns, local.pins.length * 12);
  let col = 0, y = firstY, bottom = y;
  for (const { net, pins, port, op, height } of rows) {
    if (col < columns - 1 && y - firstY + height / 2 > rowBudget && y > firstY) {
      col++;
      y = firstY;
    }
    const middle = y + height / 2;
    const x = col * stride;
    at(net, x + netX + 95, middle, 190, 30);
    if (port) at(port, x + 156, middle - (op ? 26 : 0), 188, 36);
    if (op) at(op, x + netX - channel - 118, middle + (port ? 26 : 0), 236, 36);
    for (const [i, pin] of pins.entries()) {
      at(pin, width - 6, middle + (i - (pins.length - 1) / 2) * 12, 12, 8);
    }
    y += height;
    bottom = Math.max(y, bottom);
  }
  if (columns > 1 && local.pins.length) {
    // Every parent-side terminal needs a distinct point on the east rail.
    const ordered = local.pins.slice().sort((a, b) => a.y! - b.y!);
    bottom = Math.max(bottom, firstY + ordered.length * 12);
    ordered.forEach((pin, i) => { pin.y = firstY + (i + .5) * (bottom - firstY) / ordered.length; });
  }
  const height = bottom + laneSpace + 8;
  const column = (part: RenderSymbol) => Math.floor(part.x! / stride);
  let track = 0;
  for (const wire of local.wires) {
    const offset = (++track * .61803398875) % 1;
    const detour = (a: RenderPoint, b: RenderPoint, first: number, last: number) => {
      const lane = laneSpace * (.1 + offset * .8);
      const y = a.y + b.y < height ? firstY - lane : bottom + lane;
      return [a, { x: first, y: a.y }, { x: first, y }, { x: last, y }, { x: last, y: b.y }, b];
    };
    if (wire.kind === 'module-port') {
      const out = wire.direction === 'out';
      const port = local.byId.get((out ? wire.sourceId : wire.targetId)!) as RenderSymbol;
      const edge = side(port, -1), lane = 12 + offset * 36;
      const points = column(port) ? detour({ x: 0, y: edge.y }, edge, lane, edge.x - lane) : [];
      wire.bendPoints = out ? points.reverse() : points;
      continue;
    }
    const net = local.byId.get(wire.netId!) as RenderSymbol;
    const fromNet = wire.sourceId === net.id;
    const other = local.byId.get((fromNet ? wire.targetId : wire.sourceId)!) as RenderSymbol;
    const sign = wire.kind === 'child-port' ? 1 : -1;
    const a = side(net, sign), b = side(other, -sign);
    const x = netX - 12 - offset * (channel - 24);
    const first = column(net) * stride + x, last = column(other) * stride + x;
    let points: RenderPoint[];
    if (wire.kind === 'assign-source' && first !== last) {
      points = detour(a, b, first, last);
    } else if (sign === 1 && column(net) !== columns - 1) {
      points = detour(a, b, a.x + 12 + offset * 60, b.x - 12 - offset * 48);
    } else {
      points = route(a, b, wire.kind === 'assign-source' ? first : undefined);
    }
    wire.bendPoints = fromNet ? points : points.reverse();
  }
  return { width, height };
}

// A column shelf keeps every child in its own rectangle and leaves lanes
// between columns. Prefer compact outlines and a landscape board at the top.
function pack(group: SchematicGroup, measure: (group: SchematicGroup) => Size): Block {
  const local = measure(group);
  const children = group.children.map(child => pack(child, measure)).sort((a, b) => b.width - a.width);
  const area = children.reduce((sum, c) => sum + c.width * c.height, local.width * local.height);
  const gap = Math.max(104, Math.min(820, Math.round(Math.sqrt(area) * .032)));
  const aspect = group.parentId ? 1.4 : 2.15;
  const minHeight = Math.max(local.height, ...children.map(c => c.height));
  const ideal = Math.sqrt(area / aspect);
  let best = Infinity;
  const block: Block = { group, local, gap, children, width: 0, height: 0, x: 0, y: 0 };
  for (const height of new Set([minHeight, ...[.8, 1, 1.2, 1.45, 1.7].map(k => Math.max(minHeight, ideal * k))])) {
    const columns: Array<{ x: number; bottom: number }> = [];
    const positions: RenderPoint[] = [];
    let width = gap + local.width, used = local.height;
    for (const child of children) {
      let column = columns.find(c => c.bottom + child.height <= height);
      if (!column) {
        column = { x: width + gap, bottom: 0 };
        columns.push(column);
        width += gap + child.width;
      }
      positions.push({ x: column.x, y: column.bottom + gap });
      column.bottom += child.height + gap;
      used = Math.max(used, column.bottom - gap);
    }
    const score = width * used * Math.exp((group.parentId ? .6 : 1.4) * Math.abs(Math.log(width / used / aspect)));
    if (score >= best) continue;
    best = score;
    block.width = width + gap;
    block.height = used + 2 * gap;
    children.forEach((child, i) => Object.assign(child, positions[i]));
  }
  return block;
}

// A wide processor can leave most of its column empty below it. Try
// wrapping the same width-ordered modules into rows at board level only.
// Keep the existing geometry unless both board dimensions shrink.
function compactBoard(block: Block) {
  const { children, gap, local } = block;
  const left = local.width + 2 * gap;
  let x = left, y = gap, width = 0, bottom = gap;
  const positions: RenderPoint[] = [];
  for (const child of children) {
    if (x + child.width + gap > block.width) {
      x = left;
      y = bottom + gap;
    }
    positions.push({ x, y });
    x += child.width + gap;
    width = Math.max(width, x);
    bottom = Math.max(bottom, y + child.height);
  }
  const height = Math.max(bottom + gap, local.height + 2 * gap);
  if (width >= block.width || height >= block.height) return;
  Object.assign(block, { width, height, rows: true });
  children.forEach((child, i) => Object.assign(child, positions[i]));
}

// The only cross-scope links are explicit module ports. Route them through
// the parent/column gaps, so no connection crosses another module's gates.
function bridge(board: SchematicBoard, parent: Block, block: Block, wire: RenderWire, track: number) {
  const out = wire.direction === 'out';
  const pin = board.list.byId.get((out ? wire.targetId : wire.sourceId)!) as RenderPin;
  const io = block.group.local.byId.get((out ? wire.sourceId : wire.targetId)!) as RenderSymbol;
  const local = wire.bendPoints ?? [];
  const start = side(pin, 1), end = (out ? local.at(-1) : local[0]) ?? side(io, -1);
  const lane = .1 + (track * .61803398875 % 1) * .8;
  const first = start.x + parent.gap * lane;
  const last = block.group.bounds!.left - parent.gap * (1 - lane);
  const p = parent.group.bounds!;
  const top = (start.y + end.y) / 2 < (p.top + p.bottom) / 2;
  // A row has a clear horizontal channel directly above all its modules.
  const y = parent.rows ? block.group.bounds!.top - parent.gap * (1 - lane)
    : top ? p.top + parent.gap * lane : p.bottom - parent.gap * lane;
  const points = last <= first + 1 ? route(start, end, first) : [
    start, { x: first, y: start.y }, { x: first, y }, { x: last, y }, { x: last, y: end.y }, end
  ];
  wire.bendPoints = out ? [...local.slice(0, -1), ...points.reverse()] : [...points, ...local.slice(1)];
}

function position(board: SchematicBoard, block: Block, left: number, top: number, parent?: Block) {
  const { group, width, height, gap, local } = block;
  group.bounds = { left, top, right: left + width, bottom: top + height };
  const dx = left + gap, dy = top + (height - local.height) / 2;
  for (const part of [...group.local.symbols, ...group.local.pins, ...group.local.nets]) {
    if (part.type === 'component' && 'componentId' in part && board.groups.has(part.componentId || '')) continue;
    part.x! += dx;
    part.y! += dy;
  }
  let track = 0;
  for (const wire of group.local.wires) {
    for (const point of wire.bendPoints || []) {
      point.x += dx;
      point.y += dy;
    }
    if (parent && wire.kind === 'module-port') bridge(board, parent, block, wire, track++);
  }
  for (const child of block.children) {
    const box = group.local.byId.get(child.group.boxId) as RenderSymbol | undefined;
    const x = left + child.x, y = top + child.y;
    if (box) at(box, x + child.width / 2, y + child.height / 2, child.width, child.height);
    position(board, child, x, y, block);
  }
}

export function packSchematic(board: SchematicBoard, measure: (group: SchematicGroup) => Size) {
  const root = pack(board.root, measure);
  if (root.children.length > 1) compactBoard(root);
  position(board, root, 0, 0);
}

const portKinds = new Set(['io-port', 'child-port', 'assign-target', 'assign-source', 'module-port']);
export function layoutStructuralBoard(board: SchematicBoard): boolean {
  for (const { local } of board.groups.values()) {
    if (!local.symbols.some(s => s.type === 'focus' && s.classes?.includes('schem-component-fallback')) ||
        local.wires.some(w => !portKinds.has(w.kind || '') || !w.netId)) return false;
  }
  packSchematic(board, placeRows);
  return true;
}
