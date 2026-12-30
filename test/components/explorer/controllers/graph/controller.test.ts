import test from 'node:test';
import assert from 'node:assert/strict';
import { createExplorerGraphController } from '../../../../../app/components/explorer/controllers/graph/controller';

function createNoopGraphController(overrides: Record<string, unknown> = {}) {
  return createExplorerGraphController({
    dom: {},
    state: {
      activeTab: 'componentGraphTab',
      components: {
        graph: {
          destroyed: false,
          destroy() {
            this.destroyed = true;
          }
        },
        graphKey: 'k',
        graphSelectedId: 'id',
        graphLastTap: { nodeId: 'n', timeMs: 0 },
        graphLayoutEngine: 'elk',
        graphElkAvailable: true,
        graphLiveValues: new Map(),
        graphHighlightedSignal: null,
        graphShowChildren: true,
        model: null,
        sourceKey: ''
      }
    } as unknown as Parameters<typeof createExplorerGraphController>[0]['state'],
    runtime: {},
    currentComponentGraphFocusNode: () => null,
    currentSelectedComponentNode: () => null,
    renderComponentTree: () => {},
    renderComponentViews: () => {},
    createSchematicElements: () => [],
    signalLiveValueByName: () => null,
    renderComponentLiveSignals: () => {},
    renderComponentConnections: () => {},
    ...overrides
  });
}

test('explorer graph controller resets graph runtime state on destroy', () => {
  const state = {
    activeTab: 'componentGraphTab',
    components: {
      graph: {
        destroyed: false,
        destroy() {
          this.destroyed = true;
        }
      },
      graphKey: 'k',
      graphSelectedId: 'id',
      graphLastTap: { nodeId: 'n', timeMs: 0 },
      graphLayoutEngine: 'elk',
      graphElkAvailable: true,
      graphLiveValues: new Map(),
      graphHighlightedSignal: null,
      graphShowChildren: true,
      model: null,
      sourceKey: ''
    }
  };

  const controller = createNoopGraphController({ state });
  const graphRef = state.components.graph;

  controller.destroyComponentGraph();

  assert.equal(graphRef.destroyed, true);
  assert.equal(state.components.graph, null);
  assert.equal(state.components.graphKey, '');
  assert.equal(state.components.graphSelectedId, null);
  assert.equal(state.components.graphLastTap, null);
  assert.equal(state.components.graphLayoutEngine, 'none');
  assert.equal(state.components.graphElkAvailable, false);
});

test('explorer graph controller validates required callbacks', () => {
  assert.throws(
    () => createNoopGraphController({ renderComponentTree: null }),
    /requires function: renderComponentTree/
  );
});

test('explorer graph controller exposes viewport reset action', () => {
  const controller = createNoopGraphController();
  assert.equal(typeof controller.resetComponentGraphViewport, 'function');
  assert.equal(controller.resetComponentGraphViewport(), false);
});

test('simulation polls update signal values without rebuilding static graph details', () => {
  let traced = false;
  let liveReads = 0;
  let connectionReads = 0;
  let visualReads = 0;
  const focus = { id: 'top' };
  const graph = createNoopGraphController({
    runtime: { sim: { trace_enabled: () => traced } },
    currentSelectedComponentNode() { visualReads++; return focus; },
    currentComponentGraphFocusNode: () => focus,
    renderComponentLiveSignals: () => { liveReads++; },
    renderComponentConnections: () => { connectionReads++; }
  });
  graph.refreshGraphSignals();
  graph.refreshGraphSignals();
  assert.equal(visualReads, 2, 'the schematic is live before recording');
  traced = true;
  graph.refreshGraphSignals();
  assert.equal(visualReads, 3);
  traced = false;
  graph.refreshGraphSignals();
  graph.refreshGraphSignals();
  assert.equal(visualReads, 5, 'stopping recording leaves live activity enabled');
  assert.equal(liveReads, 5);
  assert.equal(connectionReads, 0);
});

test('only visible running schematics throttle polls and respect reduced motion', (t) => {
  const media = { matches: true };
  const previousMedia = globalThis.matchMedia;
  const clock = Object.getOwnPropertyDescriptor(globalThis, 'performance');
  let now = 0;
  globalThis.matchMedia = () => media as MediaQueryList;
  Object.defineProperty(globalThis, 'performance', { configurable: true, value: { now: () => now } });
  t.after(() => {
    globalThis.matchMedia = previousMedia;
    if (clock) Object.defineProperty(globalThis, 'performance', clock);
    else Reflect.deleteProperty(globalThis, 'performance');
  });
  const state = { activeTab: 'ioTab', running: true, components: { model: null } };
  let reads = 0;
  const graph = createNoopGraphController({
    state,
    renderComponentLiveSignals: () => { reads++; }
  });
  graph.refreshGraphSignals();
  assert.equal(reads, 0);
  state.activeTab = 'componentGraphTab';
  graph.refreshGraphSignals();
  now = 100;
  graph.refreshGraphSignals();
  assert.equal(reads, 1);
  now = 350;
  graph.refreshGraphSignals();
  assert.equal(reads, 2);
  media.matches = false;
  now = 370;
  graph.refreshGraphSignals();
  assert.equal(reads, 2);
  now = 400;
  graph.refreshGraphSignals();
  assert.equal(reads, 3);
  state.running = false;
  graph.refreshGraphSignals();
  assert.equal(reads, 4, 'manual steps always render immediately');
});
