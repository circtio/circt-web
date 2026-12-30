import test from 'node:test';
import assert from 'node:assert/strict';
import { createExplorerGraphRuntimeService } from '../../../../app/components/explorer/services/graph_runtime_service';
import type { ComponentModel, ComponentNode } from '../../../../app/components/explorer/lib/types';

type GraphKeyFocusNode = {
  id: string;
  children: unknown[];
  signals: unknown[];
};

type BuildGraphKeyOptions = {
  sourceKey?: string;
  focusNode: GraphKeyFocusNode;
  showChildren?: boolean;
};

function asState(value: unknown): Parameters<typeof createExplorerGraphRuntimeService>[0]['state'] {
  return value as Parameters<typeof createExplorerGraphRuntimeService>[0]['state'];
}

function asNode(value: unknown): ComponentNode {
  return value as ComponentNode;
}

function asModel(value: unknown): ComponentModel {
  return value as ComponentModel;
}

function createService(overrides: Record<string, unknown> = {}) {
  return createExplorerGraphRuntimeService({
    dom: { componentVisual: null },
    state: asState({
      theme: 'default',
      activeTab: 'componentGraphTab',
      components: {
        graph: null,
        graphKey: '',
        graphSelectedId: null,
        graphLastTap: null,
        graphLayoutEngine: 'none',
        graphElkAvailable: false,
        graphShowChildren: true,
        parseError: '',
        sourceKey: 'k',
        model: null
      }
    }),
    currentComponentGraphFocusNode: () => null,
    renderComponentTree: () => {},
    renderComponentViews: () => {},
    createSchematicElements: () => [],
    signalLiveValueByName: () => null,
    ...overrides
  });
}

function buildGraphKey({ sourceKey = 'k', focusNode, showChildren = true }: BuildGraphKeyOptions) {
  return `${sourceKey}:d3:none:${focusNode.id}:${showChildren ? 1 : 0}:${focusNode.children.length}:${focusNode.signals.length}`;
}

test('explorer graph runtime service resets graph runtime state on destroy', () => {
  const state = {
    theme: 'default',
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
      graphShowChildren: true,
      parseError: '',
      sourceKey: 'k',
      model: null
    }
  };
  const service = createService({ state });
  const graphRef = state.components.graph;

  service.destroyComponentGraph();

  assert.equal(graphRef.destroyed, true);
  assert.equal(state.components.graph, null);
  assert.equal(state.components.graphKey, '');
  assert.equal(state.components.graphSelectedId, null);
  assert.equal(state.components.graphLastTap, null);
  assert.equal(state.components.graphLayoutEngine, 'none');
  assert.equal(state.components.graphElkAvailable, false);
});

test('explorer graph runtime service builds panel metadata', () => {
  const state = {
    theme: 'default',
    activeTab: 'componentGraphTab',
    components: {
      graph: null,
      graphKey: '',
      graphSelectedId: null,
      graphLastTap: null,
      graphLayoutEngine: 'elk',
      graphElkAvailable: true,
      graphShowChildren: true,
      parseError: '',
      sourceKey: 'k',
      model: { rootId: 'top' }
    }
  };
  const service = createService({ state });

  const selected = asNode({ id: 'cpu', path: 'top.cpu' });
  const focus = asNode({ id: 'cpu', path: 'top.cpu', parentId: 'top' });
  const panel = service.describeComponentGraphPanel({ selectedNode: selected, focusNode: focus });
  assert.match(panel.meta, /layout=elk/);
  assert.equal(panel.topDisabled, false);
  assert.equal(panel.upDisabled, false);
});

test('explorer graph runtime service validates required callbacks', () => {
  assert.throws(
    () => createService({ renderComponentTree: null }),
    /requires function: renderComponentTree/
  );
});

test('renderComponentVisual builds schematic graph asynchronously and reports loading state first', async (t) => {
  const previousWindow = globalThis.window;
  const previousDocument = globalThis.document;
  const listeners = new Map<string, EventListenerOrEventListenerObject>();

  function createCanvas() {
    return {
      width: 0,
      height: 0,
      style: {},
      setAttribute() {},
      getContext(kind: string) {
        if (kind === '2d') {
          return null;
        }
        return null;
      },
      addEventListener(type: string, handler: EventListenerOrEventListenerObject) {
        listeners.set(type, handler);
      },
      removeEventListener(type: string, handler: EventListenerOrEventListenerObject) {
        const current = listeners.get(type);
        if (current === handler) {
          listeners.delete(type);
        }
      },
      getBoundingClientRect() {
        return { width: 900, height: 700, left: 0, top: 0 };
      }
    };
  }

  globalThis.window = {
    ...(previousWindow || {}),
    ELK: class ELK {
      layout() {
        return Promise.resolve({ children: [], edges: [] });
      }
    },
    addEventListener() {},
    removeEventListener() {}
  } as unknown as Window & typeof globalThis;
  globalThis.document = {
    createElement(tag: string) {
      if (tag === 'canvas') {
        return createCanvas();
      }
      return { style: {}, appendChild() {} };
    }
  } as unknown as Document;
  t.after(() => {
    globalThis.window = previousWindow;
    globalThis.document = previousDocument;
  });

  let createCalls = 0;
  let rerenderCalls = 0;
  let pollWhileMounting: (() => void) | undefined;
  let pendingText: string | undefined;
  const focusNode = asNode({ id: 'cpu', path: 'top.cpu', parentId: 'top', children: [], signals: [] });
  const model = asModel({
    rootId: 'top',
    nodes: new Map([
      ['cpu', focusNode]
    ])
  });
  let mountedLayers = 0;
  let loadingText = '';
  const componentVisual = {
    set innerHTML(value: string) { this.textContent = value; },
    get textContent() { return loadingText; },
    set textContent(value: string) {
      // Like the DOM, assigning text detaches every child canvas.
      mountedLayers = 0;
      loadingText = value;
    },
    style: {},
    clientWidth: 900,
    clientHeight: 700,
    appendChild() {
      // Like a real DOM container that just received an empty canvas.
      loadingText = '';
      mountedLayers++;
      if (pollWhileMounting) {
        queueMicrotask(pollWhileMounting);
        pollWhileMounting = undefined;
      }
    }
  };
  const state = {
    theme: 'default',
    activeTab: 'componentGraphTab',
    components: {
      graph: null,
      graphKey: '',
      graphSelectedId: null,
      graphLastTap: null,
      graphLayoutEngine: 'none',
      graphElkAvailable: false,
      graphShowChildren: true,
      graphLiveValues: new Map(),
      parseError: '',
      sourceKey: 'k',
      model
    }
  };
  const service = createService({
    dom: { componentVisual },
    state,
    currentComponentGraphFocusNode: () => focusNode,
    createSchematicElements: () => {
      createCalls += 1;
      return [];
    }
  });

  const first = service.renderComponentVisual({
    node: focusNode,
    model,
    rerender: () => {
      rerenderCalls += 1;
    }
  });

  assert.equal(first.ok, false);
  assert.equal(first.reason, 'graph-loading');
  assert.equal(createCalls, 0, 'graph build should be deferred to async task');
  assert.equal(componentVisual.textContent, 'Loading schematic...');

  state.activeTab = 'ioTab';
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.equal(createCalls, 0, 'leaving the tab cancels the deferred layout');
  state.activeTab = 'componentGraphTab';
  // The worker canvas exists before the graph handle does. A live poll can
  // land in this gap while the builder yields to the browser.
  pollWhileMounting = () => {
    service.renderComponentVisual({ node: focusNode, model, rerender: () => {}, signalsOnly: true });
    pendingText = componentVisual.textContent;
  };
  service.renderComponentVisual({ node: focusNode, model, rerender: () => { rerenderCalls++; } });
  for (let i = 0; i < 8 && !state.components.graph; i += 1) {
    await new Promise((resolve) => setTimeout(resolve, 0));
  }

  assert.equal(mountedLayers, 3, 'the worker canvas, labels and legend stay mounted');
  assert.equal(pendingText, '', 'a signal poll must not replace the new canvases with a loading message');
  assert.ok(state.components.graph, 'graph handle should be installed after async build');
  assert.ok(createCalls > 0, 'schematic elements should be built asynchronously');
  assert.ok(rerenderCalls > 0, 'graph completion should trigger rerender');
});

// --- d3 renderer tests ---

test('destroyComponentGraph cleans up d3 renderer handle', () => {
  let rendererDestroyed = false;
  let interactionsDestroyed = false;
  const state = {
    theme: 'shenzhen',
    activeTab: 'componentGraphTab',
    components: {
      graph: {
        type: 'd3',
        renderer: { destroy() { rendererDestroyed = true; }, render() {} },
        interactions: { destroy() { interactionsDestroyed = true; } },
        destroy() {
          this.renderer.destroy();
          this.interactions.destroy();
        }
      },
      graphKey: 'k',
      graphSelectedId: 'id',
      graphLastTap: { nodeId: 'n', timeMs: 0 },
      graphLayoutEngine: 'elk',
      graphElkAvailable: true,
      graphShowChildren: true,
      graphLiveValues: new Map(),
      parseError: '',
      sourceKey: 'k',
      model: null
    }
  };
  const service = createService({ state });
  service.destroyComponentGraph();

  assert.equal(state.components.graph, null);
  assert.equal(state.components.graphKey, '');
  assert.equal(rendererDestroyed, true);
  assert.equal(interactionsDestroyed, true);
});

test('describeComponentGraphPanel shows renderer info', () => {
  const state = {
    theme: 'shenzhen',
    activeTab: 'componentGraphTab',
    components: {
      graph: null,
      graphKey: '',
      graphSelectedId: null,
      graphLastTap: null,
      graphLayoutEngine: 'elk',
      graphElkAvailable: true,
      graphShowChildren: true,
      graphRenderBackend: 'canvas2d',
      graphLiveValues: new Map(),
      parseError: '',
      sourceKey: 'k',
      model: { rootId: 'top' }
    }
  };
  const service = createService({ state });
  const panel = service.describeComponentGraphPanel({
    selectedNode: asNode({ id: 'cpu', path: 'top.cpu' }),
    focusNode: asNode({ id: 'cpu', path: 'top.cpu', parentId: 'top' })
  });
  assert.match(panel.meta, /layout=elk/);
});

test('explorer graph runtime service zoom buttons adjust viewport and rerender', () => {
  let renders = 0;
  let legends = 0;
  const viewport = { x: 0, y: 0, scale: 1 };
  const state = {
    theme: 'default',
    activeTab: 'componentGraphTab',
    components: {
      graph: {
        renderer: {
          render() {
            renders += 1;
          }
        },
        canvas: {
          width: 800,
          height: 600,
          getBoundingClientRect() {
            return { width: 800, height: 600 };
          }
        },
        viewport,
        renderList: [],
        renderLegendOverlay() {
          legends += 1;
        }
      },
      graphKey: '',
      graphSelectedId: null,
      graphLastTap: null,
      graphLayoutEngine: 'elk',
      graphElkAvailable: true,
      graphShowChildren: true,
      graphLiveValues: new Map(),
      parseError: '',
      sourceKey: 'k',
      model: null
    }
  };
  const service = createService({ state });

  service.zoomInComponentGraph();
  assert.ok(viewport.scale > 1);
  assert.ok(renders > 0);
  assert.ok(legends > 0);

  const beforeOut = viewport.scale;
  service.zoomOutComponentGraph();
  assert.ok(viewport.scale < beforeOut);
});

test('explorer graph runtime service zoom-out button reaches extended minimum scale', () => {
  const viewport = { x: 0, y: 0, scale: 1 };
  const state = {
    theme: 'default',
    activeTab: 'componentGraphTab',
    components: {
      graph: {
        renderer: { render() {} },
        canvas: {
          width: 800,
          height: 600,
          getBoundingClientRect() {
            return { width: 800, height: 600 };
          }
        },
        viewport,
        renderList: []
      },
      graphKey: '',
      graphSelectedId: null,
      graphLastTap: null,
      graphLayoutEngine: 'elk',
      graphElkAvailable: true,
      graphShowChildren: true,
      graphLiveValues: new Map(),
      parseError: '',
      sourceKey: 'k',
      model: null
    }
  };
  const service = createService({ state });

  for (let i = 0; i < 40; i += 1) {
    service.zoomOutComponentGraph();
  }

  assert.ok(viewport.scale < 0.2, 'zoom-out floor should allow smaller scales than previous minimum');
  assert.ok(viewport.scale >= 0.05, 'zoom-out floor should clamp at extended minimum');
  assert.ok(viewport.scale <= 0.051, 'zoom-out floor should stay near extended minimum');
});

test('explorer graph runtime service reset viewport restores defaults and rerenders', () => {
  let renders = 0;
  let legends = 0;
  const viewport = { x: 140, y: -60, scale: 2.25 };
  const state = {
    theme: 'default',
    activeTab: 'componentGraphTab',
    components: {
      graph: {
        renderer: {
          render() {
            renders += 1;
          }
        },
        canvas: {
          width: 800,
          height: 600,
          getBoundingClientRect() {
            return { width: 800, height: 600 };
          }
        },
        viewport,
        renderList: [],
        renderLegendOverlay() {
          legends += 1;
        }
      },
      graphKey: '',
      graphSelectedId: null,
      graphLastTap: null,
      graphLayoutEngine: 'elk',
      graphElkAvailable: true,
      graphShowChildren: true,
      graphLiveValues: new Map(),
      parseError: '',
      sourceKey: 'k',
      model: null
    }
  };
  const service = createService({ state });

  const reset = service.resetComponentGraphViewport();

  assert.equal(reset, true);
  assert.equal(viewport.x, 0);
  assert.equal(viewport.y, 0);
  assert.equal(viewport.scale, 1);
  assert.ok(renders > 0);
  assert.ok(legends > 0);
});

test('schematic shows sampled signal levels and transitions independently of trace recording', (t) => {
  const previousWindow = globalThis.window;
  globalThis.window = {
    ...(previousWindow || {}),
    ELK: class ELK {}
  } as unknown as Window & typeof globalThis;
  t.after(() => {
    globalThis.window = previousWindow;
  });

  let liveValueReads = 0;
  let liveValue: number | null = 123;
  let renders = 0;
  const signalName = 'top.cpu.sig';
  const focusNode = asNode({ id: 'cpu', path: 'top.cpu', parentId: 'top', children: [], signals: [] });
  const model = asModel({ rootId: 'top' });
  const net: { valueKey: string; liveName: string; signalName: string; active?: boolean; toggled?: boolean; selected?: boolean; displayValue?: string } = {
    valueKey: 'sig_key', liveName: signalName, signalName: 'sig', active: true, toggled: true
  };
  const wire: { valueKey: string; liveName: string; signalName: string; active?: boolean; toggled?: boolean; selected?: boolean } = {
    valueKey: 'sig_key', liveName: signalName, signalName: 'sig', active: true, toggled: true
  };
  const graph = {
    renderer: { render() { renders++; } },
    renderList: { nets: [net], pins: [{ ...net }], wires: [wire] },
    viewport: { x: 0, y: 0, scale: 1 }
  };
  const state = {
    cycle: 10,
    theme: 'default',
    activeTab: 'componentGraphTab',
    components: {
      graph,
      graphKey: buildGraphKey({ focusNode }),
      graphSelectedId: null,
      graphLastTap: null,
      graphLayoutEngine: 'elk',
      graphElkAvailable: true,
      graphShowChildren: true,
      graphHighlightedSignal: { liveName: signalName },
      graphLiveValues: new Map([['sig_key', '99']]),
      parseError: '',
      sourceKey: 'k',
      model
    }
  };
  const service = createService({
    dom: {
      componentVisual: {
        innerHTML: '',
        textContent: '',
        clientWidth: 900,
        clientHeight: 700
      }
    },
    state,
    currentComponentGraphFocusNode: () => focusNode,
    signalLiveValueByName: () => {
      liveValueReads += 1;
      return liveValue;
    },
    isTraceEnabled: () => false
  });

  const sample = () => service.renderComponentVisual({
    node: focusNode,
    model,
    rerender: () => {},
    signalsOnly: true
  });

  assert.equal(sample().ok, true);
  assert.equal(liveValueReads, 1, 'pins and nets share one read per signal');
  assert.equal(net.active, true);
  assert.equal(net.toggled, true);
  assert.equal(net.selected, true);
  assert.equal(wire.active, true);
  assert.equal(wire.toggled, true);
  assert.equal(wire.selected, true);
  assert.equal(state.components.graphLiveValues.get('sig_key'), '123');
  assert.equal(renders, 1);
  sample();
  assert.equal(wire.toggled, false);
  assert.equal(wire.active, true);
  assert.equal(renders, 2, 'clear the transition after an unchanged sample');
  sample();
  assert.equal(renders, 2, 'no further drawing needed on unchanged samples');

  liveValue = null;
  sample();
  assert.equal(net.displayValue, undefined);
  assert.equal(wire.active, false);
  assert.equal(wire.toggled, false);
  assert.equal(wire.selected, true, 'selection survives missing live data');
  assert.equal(state.components.graphLiveValues.get('sig_key'), '');
  liveValue = 0;
  sample();
  assert.equal(net.displayValue, '0');
  assert.equal(wire.toggled, false, 'first known value is not a transition');
  assert.equal(wire.active, false);
  liveValue = 1;
  sample();
  assert.equal(wire.toggled, true);
  assert.equal(wire.active, true);
  state.cycle = 0;
  liveValue = 0;
  sample();
  assert.equal(wire.toggled, false, 'reset establishes a new baseline');
  assert.equal(wire.active, false);
  const drawn = renders;
  state.components.graphLayoutEngine = 'loading';
  liveValue = 1;
  sample();
  assert.equal(renders, drawn, 'do not queue unrouted placeholder geometry on the drawing worker');
});

test('renderComponentVisual animates schematic activity when trace is enabled', (t) => {
  const previousWindow = globalThis.window;
  globalThis.window = {
    ...(previousWindow || {}),
    ELK: class ELK {}
  } as unknown as Window & typeof globalThis;
  t.after(() => {
    globalThis.window = previousWindow;
  });

  let liveValue = 1;
  const signalName = 'top.cpu.sig';
  const focusNode = asNode({ id: 'cpu', path: 'top.cpu', parentId: 'top', children: [], signals: [] });
  const model = asModel({ rootId: 'top' });
  const net: { valueKey: string; liveName: string; signalName: string; active?: boolean; toggled?: boolean } = {
    valueKey: 'sig_key', liveName: signalName, signalName: 'sig'
  };
  const wire: { valueKey: string; liveName: string; signalName: string; active?: boolean; toggled?: boolean } = {
    valueKey: 'sig_key', liveName: signalName, signalName: 'sig'
  };
  const graph = {
    renderer: { render() {} },
    renderList: { nets: [net], pins: [], wires: [wire] },
    viewport: { x: 0, y: 0, scale: 1 }
  };
  const state = {
    theme: 'default',
    activeTab: 'componentGraphTab',
    components: {
      graph,
      graphKey: buildGraphKey({ focusNode }),
      graphSelectedId: null,
      graphLastTap: null,
      graphLayoutEngine: 'elk',
      graphElkAvailable: true,
      graphShowChildren: true,
      graphHighlightedSignal: null,
      graphLiveValues: new Map(),
      parseError: '',
      sourceKey: 'k',
      model
    }
  };
  const service = createService({
    dom: {
      componentVisual: {
        innerHTML: '',
        textContent: '',
        clientWidth: 900,
        clientHeight: 700
      }
    },
    state,
    currentComponentGraphFocusNode: () => focusNode,
    signalLiveValueByName: () => liveValue,
    isTraceEnabled: () => true
  });

  const first = service.renderComponentVisual({
    node: focusNode,
    model,
    rerender: () => {}
  });
  assert.equal(first.ok, true);
  assert.equal(net.active, true);
  assert.equal(net.toggled, false);
  assert.equal(wire.active, true);
  assert.equal(wire.toggled, false);

  liveValue = 2;
  const second = service.renderComponentVisual({
    node: focusNode,
    model,
    rerender: () => {}
  });
  assert.equal(second.ok, true);
  assert.equal(net.toggled, true);
  assert.equal(wire.toggled, true);
});

test('renderComponentVisual resizes schematic canvas backing store to match viewport size', (t) => {
  const previousWindow = globalThis.window;
  globalThis.window = {
    ...(previousWindow || {}),
    ELK: class ELK {}
  } as unknown as Window & typeof globalThis;
  t.after(() => {
    globalThis.window = previousWindow;
  });

  let renders = 0;
  const focusNode = asNode({ id: 'cpu', path: 'top.cpu', parentId: 'top', children: [], signals: [] });
  const model = asModel({ rootId: 'top' });
  const canvas = {
    width: 640,
    height: 360,
    getBoundingClientRect() {
      return { width: 1280, height: 720 };
    }
  };
  const legendCanvas = {
    width: 640,
    height: 360
  };
  const state = {
    theme: 'default',
    activeTab: 'componentGraphTab',
    components: {
      graph: {
        renderer: {
          render() {
            renders += 1;
          }
        },
        canvas,
        legendCanvas,
        viewport: { x: 0, y: 0, scale: 1 },
        renderList: { symbols: [], pins: [], nets: [], wires: [], byId: new Map() }
      },
      graphKey: buildGraphKey({ focusNode }),
      graphSelectedId: null,
      graphLastTap: null,
      graphLayoutEngine: 'elk',
      graphElkAvailable: true,
      graphShowChildren: true,
      graphHighlightedSignal: null,
      graphLiveValues: new Map(),
      parseError: '',
      sourceKey: 'k',
      model
    }
  };
  const service = createService({
    dom: {
      componentVisual: {
        innerHTML: '',
        textContent: '',
        clientWidth: 1280,
        clientHeight: 720
      }
    },
    state,
    currentComponentGraphFocusNode: () => focusNode,
    signalLiveValueByName: () => null,
    isTraceEnabled: () => false
  });

  const result = service.renderComponentVisual({
    node: focusNode,
    model,
    rerender: () => {}
  });

  assert.equal(result.ok, true);
  assert.equal(renders > 0, true);
  assert.equal(canvas.width, 1280);
  assert.equal(canvas.height, 720);
  assert.equal(legendCanvas.width, 1280);
  assert.equal(legendCanvas.height, 720);
});

test('the embedded schematic can refresh while System is visible without repainting after it closes', () => {
  const focus = asNode({ id: 'cpu', path: 'cpu', children: [], signals: [] });
  const model = asModel({ rootId: focus.id, nodes: new Map([[focus.id, focus]]) });
  const embed = { clientWidth: 300, clientHeight: 270 };
  let paints = 0;
  const graph = {
    renderer: { render() { paints++; } },
    renderList: { nets: [], pins: [], wires: [] },
    viewport: { x: 0, y: 0, scale: 1 }
  };
  const state = asState({ theme: 'default', activeTab: 'ioTab', components: {
    graph, graphKey: buildGraphKey({ focusNode: focus }), graphLayoutEngine: 'elk',
    graphShowChildren: true, graphLiveValues: new Map(), sourceKey: 'k', model
  } });
  const service = createService({
    dom: { componentVisual: { ...embed, closest: () => embed } },
    state, currentComponentGraphFocusNode: () => focus
  });
  const draw = () => service.renderComponentVisual({ node: focus, model, rerender() {} });
  draw();
  assert.equal(paints, 1);
  embed.clientWidth = 0;
  draw();
  assert.equal(paints, 1);
});
