// ELK layout adapter for the RenderList.
// Builds an ELK graph from the RenderList, runs layout, and applies positions back.

import ELK, { type ElkNode, type ElkPort, type ElkExtendedEdge } from 'elkjs/lib/elk-api';
import type { RenderList, RenderPin, RenderWire } from '@circt/visualizer';
import { asRecord } from '../lib/types';
import { packSchematic } from './schematic_packing';
import type { SchematicBoard } from '../lib/schematic_board';

interface ElkSectionPoint {
  x: number;
  y: number;
}

interface ElkSection {
  startPoint?: ElkSectionPoint;
  bendPoints?: ElkSectionPoint[];
  endPoint?: ElkSectionPoint;
}

interface ElkEdge {
  id: string;
  sources?: string[];
  targets?: string[];
  sections?: ElkSection[];
}

interface ElkGraph {
  id: string;
  children: ElkNode[];
  edges: ElkExtendedEdge[];
  layoutOptions: ReturnType<typeof elkPortLayoutOptions>;
}

interface ElkResult {
  children?: ElkNode[];
  edges?: ElkEdge[];
}

export function elkPortLayoutOptions(edgeCount = 0) {
  // On dense circuits the model-order comparisons and simplex placement can
  // take over a minute (848 edges in the Game Boy LCD). Keep the layer sweep,
  // port constraints and orthogonal routes, but let ELK reorder large graphs.
  const dense = edgeCount > 512;
  return {
    algorithm: 'layered',
    'elk.direction': 'RIGHT',
    'elk.edgeRouting': 'ORTHOGONAL',
    'elk.layered.crossingMinimization.strategy': 'LAYER_SWEEP',
    'elk.layered.nodePlacement.strategy': dense ? 'BRANDES_KOEPF' : 'NETWORK_SIMPLEX',
    'elk.layered.nodePlacement.favorStraightEdges': 'true',
    'elk.layered.considerModelOrder.strategy': dense ? 'NONE' : 'NODES_AND_EDGES',
    'elk.layered.spacing.nodeNodeBetweenLayers': '74',
    'elk.spacing.nodeNode': '42',
    'elk.spacing.edgeNode': '28',
    'elk.spacing.edgeEdge': '15',
    'elk.padding': '[left=36,top=36,right=36,bottom=36]',
    'elk.separateConnectedComponents': 'true'
  };
}

export function toElkPortSide(side: unknown): 'WEST' | 'EAST' | 'NORTH' | 'SOUTH' {
  const raw = String(side || '').toLowerCase();
  if (raw === 'left') return 'WEST';
  if (raw === 'right') return 'EAST';
  if (raw === 'top') return 'NORTH';
  if (raw === 'bottom') return 'SOUTH';
  return 'WEST';
}

export function buildElkGraph(renderList: RenderList): ElkGraph {
  const children: ElkNode[] = [];

  const pinsBySymbol = new Map<string, RenderPin[]>();
  for (const pin of renderList.pins) {
    const sid = pin.symbolId;
    if (!sid) {
      continue;
    }
    const list = pinsBySymbol.get(sid) || [];
    list.push(pin);
    pinsBySymbol.set(sid, list);
  }

  for (const sym of renderList.symbols) {
    const pins = pinsBySymbol.get(sym.id) || [];
    const ports: ElkPort[] = pins.map((pin) => ({
      id: pin.id,
      width: Math.max(8, pin.width || 12),
      height: Math.max(6, pin.height || 8),
      layoutOptions: {
        'elk.port.side': toElkPortSide(pin.side),
        'elk.port.index': String(Number(pin.order) || 0)
      }
    }));

    // Allow space for names on both sides of a module. ELK owns port
    // ordering, including when it reverses adjacent rows to avoid crossings.
    const chip = sym.type === 'component' || sym.type === 'focus';
    const rows = (side: string) => pins.filter(pin => pin.side === side && pin.label).length;
    const count = chip ? Math.max(rows('left'), rows('right')) : 0;
    const textWidth = Math.min(230, (sym.label || '').split('\n')[0].length * 8 + 24);
    children.push({
      id: sym.id,
      width: Math.max(92, sym.width || 150, textWidth, count ? 296 : 0),
      height: Math.max(36, sym.height || 64, count * 22 + 12),
      ports,
      layoutOptions: {
        'elk.portConstraints': 'FIXED_SIDE'
      }
    });
  }

  for (const net of renderList.nets) {
    children.push({
      id: net.id,
      width: Math.max(26, net.width || 52),
      height: Math.max(12, net.height || 18)
    });
  }

  const edges: ElkExtendedEdge[] = [];
  for (const wire of renderList.wires) {
    if (!wire.sourceId || !wire.targetId) {
      continue;
    }
    edges.push({
      id: wire.id,
      sources: [wire.sourceId],
      targets: [wire.targetId]
    });
  }

  return {
    id: 'root',
    children,
    edges,
    layoutOptions: elkPortLayoutOptions(edges.length)
  };
}

function readNumber(value: unknown, fallback: number): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function collectEdgePoints(edge: ElkEdge): Array<{ x: number; y: number }> {
  const points: Array<{ x: number; y: number }> = [];
  const sections = Array.isArray(edge.sections) ? edge.sections : [];
  for (const section of sections) {
    if (section.startPoint) {
      points.push({ x: section.startPoint.x, y: section.startPoint.y });
    }
    if (Array.isArray(section.bendPoints)) {
      for (const bp of section.bendPoints) {
        points.push({ x: bp.x, y: bp.y });
      }
    }
    if (section.endPoint) {
      points.push({ x: section.endPoint.x, y: section.endPoint.y });
    }
  }
  return points;
}

function isRenderWire(value: unknown): value is RenderWire {
  const record = asRecord(value);
  return !!record && typeof record.sourceId === 'string' && typeof record.targetId === 'string';
}

function isRenderPin(value: unknown): value is RenderPin {
  const record = asRecord(value);
  return !!record && typeof record.symbolId === 'string';
}

function mapChildren(elkResult: ElkResult): Map<string, ElkNode> {
  const mapped = new Map<string, ElkNode>();
  const children = Array.isArray(elkResult.children) ? elkResult.children : [];
  for (const child of children) {
    const childRecord = asRecord(child);
    if (!childRecord) {
      continue;
    }
    const id = String(childRecord.id || '').trim();
    if (!id) {
      continue;
    }
    mapped.set(id, child as ElkNode);
  }
  return mapped;
}

export function applyElkResult(renderList: RenderList, elkResult: ElkResult): void {
  if (!elkResult || !Array.isArray(elkResult.children)) {
    return;
  }

  const childById = mapChildren(elkResult);

  for (const sym of renderList.symbols) {
    const node = childById.get(sym.id);
    if (!node) {
      continue;
    }

    const w = readNumber(node.width, readNumber(sym.width, 150));
    const h = readNumber(node.height, readNumber(sym.height, 64));
    sym.width = w;
    sym.height = h;
    sym.x = readNumber(node.x, 0) + w * 0.5;
    sym.y = readNumber(node.y, 0) + h * 0.5;

    const ports = Array.isArray(node.ports) ? node.ports : [];
    for (const port of ports) {
      const pinCandidate = renderList.byId.get(String(port.id || ''));
      if (!isRenderPin(pinCandidate)) {
        continue;
      }
      const pw = readNumber(port.width, pinCandidate.width || 14);
      const ph = readNumber(port.height, pinCandidate.height || 10);
      pinCandidate.x = readNumber(node.x, 0) + readNumber(port.x, 0) + pw * 0.5;
      pinCandidate.y = readNumber(node.y, 0) + readNumber(port.y, 0) + ph * 0.5;
    }
  }

  for (const net of renderList.nets) {
    const node = childById.get(net.id);
    if (!node) {
      continue;
    }
    const w = readNumber(node.width, net.width || 52);
    const h = readNumber(node.height, net.height || 18);
    net.x = readNumber(node.x, 0) + w * 0.5;
    net.y = readNumber(node.y, 0) + h * 0.5;
  }

  if (!Array.isArray(elkResult.edges)) {
    return;
  }

  for (const edge of elkResult.edges) {
    const wireCandidate = renderList.byId.get(String(edge.id || ''));
    if (!isRenderWire(wireCandidate)) {
      continue;
    }
    const points = collectEdgePoints(edge);
    if (points.length >= 2) {
      wireCandidate.bendPoints = points;
    }
  }
}

// Route each actual module independently in one worker request. Parent
// terminals move to the right edge of the local circuit, child terminals
// enter from the left. Nesting the routed rectangles after this pass avoids
// forcing every smaller sibling to span the height of an entire CPU.
export function buildBoardGraph(board: SchematicBoard): ElkNode {
  const children: ElkNode[] = [];
  for (const group of board.groups.values()) {
    const graph = buildElkGraph(group.local);
    const boxes = new Set(group.children.map(c => c.boxId));
    const ports: ElkPort[] = [];
    const terminal = (id: string, side: 'WEST' | 'EAST') => {
      ports.push({
        id, width: 14, height: 10,
        layoutOptions: { 'elk.port.side': side, 'elk.port.index': String(ports.length) }
      });
    };
    for (const symbol of graph.children) {
      if (boxes.has(symbol.id)) for (const p of symbol.ports || []) terminal(p.id, 'EAST');
    }
    for (const edge of graph.edges) {
      const wire = group.local.byId.get(edge.id) as RenderWire;
      if (wire.kind !== 'module-port') continue;
      const endpoint = wire.direction === 'out' ? edge.targets : edge.sources;
      endpoint[0] = 'entry:' + endpoint[0];
      terminal(endpoint[0], 'WEST');
    }
    children.push({
      ...graph, id: group.boxId, ports,
      children: graph.children.filter(n => !boxes.has(n.id)),
      layoutOptions: {
        ...graph.layoutOptions,
        'elk.layered.nodePlacement.strategy': 'BRANDES_KOEPF',
        'elk.layered.considerModelOrder.strategy': 'NONE',
        'elk.layered.thoroughness': '1',
        'elk.spacing.nodeNode': '22', 'elk.spacing.edgeNode': '14',
        'elk.spacing.edgeEdge': '6', 'elk.spacing.edgeEdgeBetweenLayers': '5',
        'elk.portConstraints': 'FIXED_SIDE'
      }
    });
  }
  return { id: 'board', layoutOptions: { algorithm: 'rectpacking' }, children };
}

export function applyBoardLayout(board: SchematicBoard, result: ElkNode) {
  const circuits = mapChildren(result);
  packSchematic(board, group => {
    const layout = circuits.get(group.boxId);
    if (!layout) throw new Error('Missing module layout: ' + group.id);
    applyElkResult(group.local, layout);
    for (const port of layout.ports || []) {
      const pin = group.local.byId.get(port.id);
      if (!isRenderPin(pin)) continue;
      pin.x = (port.x || 0) + (port.width || 14) / 2;
      pin.y = (port.y || 0) + (port.height || 10) / 2;
    }
    return { width: layout.width || 0, height: layout.height || 0 };
  });
}

async function layoutInWorker(url: string, graph: ElkNode, signal: AbortSignal) {
  let worker: Worker;
  try {
    worker = new Worker(url, { type: 'module' });
  } catch {
    return null;
  }

  // ELK owns onmessage and rejects invalid graphs, but its promises do
  // not settle if the script fails to load or the graph is replaced.
  let stop!: () => void;
  const stopped = new Promise<null>(resolve => {
    stop = () => resolve(null);
    signal.addEventListener('abort', stop, { once: true });
    worker.onerror = event => { event.preventDefault(); stop(); };
    worker.onmessageerror = stop;
  });
  try {
    const elk = new ELK({ workerFactory: () => worker });
    return await Promise.race([elk.layout(graph), stopped]);
  } finally {
    signal.removeEventListener('abort', stop);
    worker.terminate();
  }
}

export async function runElkLayout(renderList: RenderList, signal: AbortSignal, board?: SchematicBoard) {
  if (signal.aborted) return;
  const url = new URL('./assets/pkg/elk-worker.min.js', document.baseURI).href;
  const graph = board ? buildBoardGraph(board) : buildElkGraph(renderList);
  let result = await layoutInWorker(url, graph, signal);
  if (!result && !signal.aborted) {
    const { default: local } = await import(url) as { default: { Worker: new () => Worker } };
    if (signal.aborted) return;
    const elk = new ELK({ workerFactory: () => new local.Worker() });
    result = await elk.layout(graph);
  }
  if (signal.aborted) return;
  if (!result?.children) throw new Error('ELK returned no nodes');
  if (board) applyBoardLayout(board, result);
  else applyElkResult(renderList, result);
}
