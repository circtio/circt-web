import test from 'node:test';
import assert from 'node:assert/strict';
import { focusSchematic, schematicVisible } from '../../../../app/components/explorer/lib/schematic_focus';
import { buildComponentModel } from '../../../../app/components/explorer/lib/model_utils';
import { createExplorerStateSlice } from '../../../../app/components/explorer/state/slice';
import type { ExplorerStateLike } from '../../../../app/components/explorer/lib/types';

test('hierarchy links resolve against the loaded model and center once on an actual signal', () => {
  const state: ExplorerStateLike = createExplorerStateSlice();
  const model = buildComponentModel({ ir: { name: 'board', children: [{ name: 'cpu' }] } });
  state.components.model = model;
  const cpu = model.nodes.get(model.rootId!)!.children[0];
  focusSchematic(state, cpu, 'result', 'cpu__result');
  assert.equal(state.components.graphFocusId, cpu);
  assert.equal(state.components.selectedNodeId, cpu);
  assert.equal(state.components.graphShowChildren, true);
  assert.deepEqual(state.components.graphHighlightedSignal,
    { signalName: 'result', liveName: 'cpu__result', centerOnOpen: true });
  focusSchematic(state, 'stale');
  assert.equal(state.components.graphFocusId, cpu);
  focusSchematic(state, model.rootId!);
  assert.equal(state.components.graphHighlightedSignal, null);
});

test('schematic polling works on the graph tab and only in a visible System embed', () => {
  const state: ExplorerStateLike = { ...createExplorerStateSlice(), activeTab: 'componentGraphTab' };
  assert.equal(schematicVisible(state, {}), true);
  state.activeTab = 'ioTab';
  assert.equal(schematicVisible(state, {}), false);
  const embed = { clientWidth: 260, clientHeight: 220 };
  const dom = { componentVisual: { closest: () => embed } as unknown as HTMLElement };
  assert.equal(schematicVisible(state, dom), true);
  embed.clientHeight = 0;
  assert.equal(schematicVisible(state, dom), false);
});
