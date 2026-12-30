import { layoutStructuralBoard } from '../../../../app/components/explorer/renderers/schematic_packing';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { loadHierarchySources } from '../../../../app/components/explorer/services/hierarchy_sources';
import assert from 'node:assert/strict';
import { createExplorerInspectorController } from '../../../../app/components/explorer/controllers/inspector_controller';
import { buildComponentModel } from '../../../../app/components/explorer/lib/model_utils';
import { createExplorerStateSlice } from '../../../../app/components/explorer/state/slice';
import { buildSchematicBoardAsync, buildSchematicBoard, updateBoardActivity } from '../../../../app/components/explorer/lib/schematic_board';
import { buildBoardGraph, applyBoardLayout } from '../../../../app/components/explorer/renderers/elk_layout_adapter';
import type { ExplorerStateLike } from '../../../../app/components/explorer/lib/types';

const port = (name: string) => ({ name, direction: 'in', width: 8 });
const connected = (name: string) => ({
  name, ports: [port('data')],
  connections: [{ port_name: 'data', direction: 'in', signal: { kind: 'signal', name: 'data', width: 8 } }]
});

function makeBoard(state: ExplorerStateLike) {
  const model = state.components.model!;
  const inspector = createExplorerInspectorController({
    state, dom: {}, runtime: {},
    renderComponentInspectorView() {}, renderComponentConnectionsView() {},
    renderComponentLiveSignalsView() {}, clearComponentConnectionsView() {}
  });
  return buildSchematicBoard(model, model.nodes.get(model.rootId!)!, inspector.createSchematicElements);
}

function fixture() {
  const model = buildComponentModel({
    ir: {
      name: 'board', ports: [port('data')],
      instances: [
        { ...connected('core'), instances: [connected('alu')] },
        { name: 'memory', ports: [port('data')], connections: [] }
      ]
    },
    names: ['data', 'core__data', 'core__alu__data', 'memory__data']
  });
  const state: ExplorerStateLike = createExplorerStateSlice();
  state.components.model = model;
  const board = makeBoard(state);
  return { board, model, state };
}

test('one routed board contains nested circuits, explicit interconnect and separate signal scopes', () => {
  const { board, model } = fixture();
  const { groups, list } = board;
  assert.equal(groups.size, 4);
  const [top, core, alu, memory] = [...model.nodes.values()];
  assert.equal(groups.get(core.id)?.level, 'system');
  assert.equal(groups.get(memory.id)?.level, 'system');
  assert.equal(groups.get(alu.id)?.level, 'micro');
  assert.equal(groups.get(alu.id)?.parentId, core.id);
  assert.equal(list.nets.length, 4);
  assert.equal(new Set(list.nets.map(n => n.liveName)).size, 4);
  const entries = [...list.nets, ...list.symbols, ...list.pins, ...list.wires];
  assert.equal(new Set(entries.map(n => n.id)).size, entries.length);
  assert.ok(entries.every(e => list.byId.get(e.id) === e));
  assert.equal(list.wires.filter(w => w.kind === 'child-port').length, 2);
  assert.ok(list.wires.every(w => list.byId.has(w.sourceId!) && list.byId.has(w.targetId!)));
  const graph = buildBoardGraph(board);
  assert.equal(graph.children?.length, groups.size, 'ELK receives one local circuit per group');
  const result = updateBoardActivity(board, memory.id, {
    signalLiveValueByName: name => name === 'memory__data' ? 29 : 0,
    toBigInt: value => BigInt(Number(value)),
    highlightedSignal: { signalName: 'data', liveName: 'memory__data' }
  });
  assert.deepEqual(list.nets.filter(n => n.selected).map(n => n.liveName), ['memory__data']);
  assert.equal(result.get('memory__data'), '29');
  assert.equal(groups.get(top.id)?.local.nets[0].displayValue, '0x00');
  assert.equal(groups.get(memory.id)?.local.nets[0].displayValue, '0x1D');
});

test('nested local routes, symbols and groups all use board coordinates', () => {
  const { board, model } = fixture();
  const [top, core, alu] = [...model.nodes.values()];
  const graph = buildBoardGraph(board);
  const scope = board.groups.get(alu.id)!;
  const logic = scope.local;
  const leaf = graph.children!.find(g => g.id === scope.boxId)!;
  for (const local of graph.children!) Object.assign(local, { width: 500, height: 340 });
  const net = leaf.children!.find(n => n.id === logic.nets[0].id)!;
  Object.assign(net, { x: 150, y: 90, width: 80, height: 40 });
  const edge = leaf.edges!.find(e => e.id === logic.wires[0].id)!;
  edge.sections = [{ id: 's', startPoint: { x: 80, y: 110 }, endPoint: { x: 150, y: 110 } }];
  applyBoardLayout(board, graph);
  const root = board.groups.get(top.id)!.bounds!;
  const parent = board.groups.get(core.id)!.bounds!;
  const box = scope.bounds!;
  assert.ok(root.left < parent.left && parent.left < box.left);
  assert.ok(root.right > parent.right && parent.right > box.right);
  const x = (box.left + box.right - 500) / 2, y = (box.top + box.bottom - 340) / 2;
  assert.deepEqual([logic.nets[0].x, logic.nets[0].y], [x + 190, y + 110]);
  assert.deepEqual(logic.wires[0].bendPoints, [{ x: x + 80, y: y + 110 }, { x: x + 150, y: y + 110 }]);
});

test('the full AO486 packs the UARTs side by side and keeps port routes clear of other modules', async () => {
  const read = (path: string) => readFileSync(new URL('../../../../' + path, import.meta.url));
  const model = buildComponentModel({ ir: JSON.parse(read('assets/ao486/system_hierarchy.json').toString()) });
  const state: ExplorerStateLike = { ...createExplorerStateSlice(), runnerPreset: 'ao486' };
  state.components.model = model;
  await loadHierarchySources(state, async path => new Response(read(path)));
  const board = makeBoard(state);
  assert.equal(layoutStructuralBoard(board), true);
  const { children, bounds } = board.root;
  const uart = (name: string) => children.find(c => model.nodes.get(c.id)?.name === name)!.bounds!;
  assert.equal(uart('uart1').top, uart('uart2').top);
  let occupied = 0, connections = 0;
  for (const child of children) {
    const box = child.bounds!;
    occupied += (box.right - box.left) * (box.bottom - box.top);
    for (const sibling of children) {
      if (child === sibling) continue;
      const b = sibling.bounds!;
      assert.ok(box.right < b.left || b.right < box.left || box.bottom < b.top || b.bottom < box.top);
    }
    for (const wire of child.local.wires) {
      if (wire.kind !== 'module-port') continue;
      connections++;
      const path = wire.bendPoints!;
      assert.ok(path.length >= 2);
      for (let i = 1; i < path.length; i++) {
        const a = path[i - 1], b = path[i];
        assert.ok(a.x === b.x || a.y === b.y);
        for (const sibling of children) {
          if (sibling === child) continue;
          const r = sibling.bounds!;
          assert.ok(Math.max(a.x, b.x) <= r.left || Math.min(a.x, b.x) >= r.right ||
            Math.max(a.y, b.y) <= r.top || Math.min(a.y, b.y) >= r.bottom,
            `${child.label} port intersects ${sibling.label}`);
        }
      }
    }
  }
  assert.equal(connections, board.root.local.pins.length);
  assert.ok(occupied > bounds!.right * bounds!.bottom * 2 / 3);
});

test('more than 120 hardware pins remain on the schematic and in the matching scope', () => {
  const names = Array.from({ length: 155 }, (_, i) => 'input' + i);
  const model = buildComponentModel({ ir: { name: 'bus', ports: names.map(port) }, names });
  const state: ExplorerStateLike = createExplorerStateSlice();
  state.components.model = model;
  const board = makeBoard(state);
  assert.equal(board.list.wires.length, 155);
  assert.equal(board.list.nets.length, 155);
  assert.equal(layoutStructuralBoard(board), true);
  const b = board.root.bounds!;
  assert.ok(b.right > b.bottom * .7, 'a large port list uses multiple banks');
  assert.ok(board.list.wires.every(w => w.bendPoints?.length === 2));
});

test('structural boards keep every pin, wire and group in its owning circuit without overlap', () => {
  const { board } = fixture();
  assert.equal(layoutStructuralBoard(board), true);
  const { list } = board;
  for (const wire of list.wires) {
    const route = wire.bendPoints!;
    assert.ok(route.length >= 2);
    assert.ok(route.slice(1).every((p, i) => p.x === route[i].x || p.y === route[i].y));
    for (const [id, p] of [[wire.sourceId!, route[0]], [wire.targetId!, route.at(-1)!]] as const) {
      const end = list.byId.get(id) as { x: number; y: number; width: number; height: number };
      assert.ok(Math.abs(p.x - end.x) <= end.width / 2 && Math.abs(p.y - end.y) <= end.height / 2);
    }
  }
  for (const { bounds, children, local } of board.groups.values()) {
    const b = bounds!;
    assert.ok(b.right > b.left && b.bottom > b.top);
    for (const part of [...local.nets, ...local.symbols, ...local.pins]) {
      assert.ok(part.x! - part.width! / 2 >= b.left && part.x! + part.width! / 2 <= b.right);
      assert.ok(part.y! - part.height! / 2 >= b.top && part.y! + part.height! / 2 <= b.bottom);
    }
    for (const child of children) for (const sibling of children) {
      if (child === sibling) continue;
      const a = child.bounds!, d = sibling.bounds!;
      assert.ok(a.right < d.left || d.right < a.left || a.bottom < d.top || d.bottom < a.top);
    }
  }
});


test('building a large hierarchy yields to the UI and can be cancelled without placing a partial board', async () => {
  const model = buildComponentModel({
    ir: { name: 'board', instances: Array.from({ length: 300 }, (_, i) => connected('alu' + i)) }
  });
  let visited = 0;
  const board = await buildSchematicBoardAsync(model, model.nodes.get(model.rootId!)!, () => {
    visited++;
    return [];
  }, true, async () => false);
  assert.ok(visited > 0 && visited < 301);
  assert.equal(board, null);
});
