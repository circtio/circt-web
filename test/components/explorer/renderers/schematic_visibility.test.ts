import test from 'node:test';
import assert from 'node:assert/strict';
import { visibleSchematic } from '../../../../app/components/explorer/renderers/schematic_visibility';
import type { RenderList } from '@circt/visualizer';

test('panning a dense board reuses live elements and keeps traces with both endpoints outside the viewport', () => {
  const list: RenderList = {
    symbols: [], nets: [], pins: [], byId: new Map(),
    wires: [
      { id: 'cross', bendPoints: [{ x: -50, y: 60 }, { x: 500, y: 60 }] },
      { id: 'far', bendPoints: [{ x: 300, y: 10 }, { x: 300, y: 60 }] }
    ]
  };
  const view = { x: 0, y: 0, scale: 1 };
  const visible = visibleSchematic(list, view, 100, 100);
  assert.deepEqual(visible.wires.map(w => w.id), ['cross']);
  list.wires[0].selected = true;
  assert.equal(visible.wires[0].selected, true);
  assert.equal(visibleSchematic(list, view, 100, 100), visible);
  view.x = -250;
  assert.equal(visibleSchematic(list, view, 100, 100).wires.length, 2);
  view.x = 0;
  assert.equal(visibleSchematic(list, view, 400, 100).wires.length, 2);
  assert.equal(list.wires.length, 2);
});
