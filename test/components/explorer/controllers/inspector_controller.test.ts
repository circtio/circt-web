import test from 'node:test';
import assert from 'node:assert/strict';
import { createExplorerInspectorController } from '../../../../app/components/explorer/controllers/inspector_controller';
import { buildComponentModel } from '../../../../app/components/explorer/lib/model_utils';

function createNoopRenderers() {
  const noop = () => {};
  return {
    renderComponentInspectorView: noop,
    renderComponentLiveSignalsView: noop,
    renderComponentConnectionsView: noop,
    clearComponentConnectionsView: noop
  };
}

test('explorer inspector summarizeExpr formats representative expressions', () => {
  const controller = createExplorerInspectorController({
    dom: {},
    state: { components: {} } as unknown as Parameters<typeof createExplorerInspectorController>[0]['state'],
    runtime: {},
    ...createNoopRenderers()
  });

  assert.equal(controller.summarizeExpr({ op: '+', left: { name: 'a' }, right: { value: 1, width: 8 } }), 'a + lit(1:8)');
  assert.equal(controller.summarizeExpr({ selector: { name: 'sel' }, cases: [] }), 'mux(sel)');
  assert.equal(controller.summarizeExpr(null), '-');
});

test('explorer inspector resolveNodeSignalRef resolves live names from lookup', () => {
  const signal = {
    name: 'clk',
    fullName: 'top.clk',
    liveName: 'top.clk',
    width: 1,
    kind: 'wire',
    direction: null,
    declaration: null
  };
  const controller = createExplorerInspectorController({
    dom: {},
    state: { components: {} } as unknown as Parameters<typeof createExplorerInspectorController>[0]['state'],
    runtime: {},
    ...createNoopRenderers()
  });

  const ref = controller.resolveNodeSignalRef(
    {
      id: 'top',
      parentId: null,
      name: 'top',
      kind: 'module',
      path: 'top',
      pathTokens: ['top'],
      children: [],
      signals: [],
      rawRef: null,
      _signalKeys: new Set<string>()
    },
    new Map([
      ['clk', signal]
    ]),
    'clk',
    1
  );

  assert.deepEqual(ref, {
    name: 'clk',
    liveName: 'top.clk',
    width: 1,
    valueKey: 'top.clk'
  });
});

test('a module derived from flat IR displays its exported internal nets', () => {
  const model = buildComponentModel({ names: ['alu__sum'] });
  const controller = createExplorerInspectorController({
    dom: {},
    state: { components: {} } as unknown as Parameters<typeof createExplorerInspectorController>[0]['state'],
    runtime: {},
    ...createNoopRenderers()
  });
  const alu = model.nodes.get(model.pathMap!.get('alu')!)!;
  const elements = controller.createSchematicElements(model, alu, true);
  assert.ok(elements.some(element => {
    const { data } = element as { data: Record<string, unknown> };
    return data.nodeRole === 'net' && data.liveName === 'alu__sum';
  }));
});

test('layout and viewport changes reuse static connections until a source or selection changes', () => {
  const schematicBundleByPath = new Map();
  let renders = 0;
  const controller = createExplorerInspectorController({
    dom: {},
    state: { components: { schematicBundleByPath } } as unknown as Parameters<typeof createExplorerInspectorController>[0]['state'],
    runtime: {},
    ...createNoopRenderers(),
    renderComponentConnectionsView: () => { renders++; }
  });
  const node = {
    id: 'top', parentId: null, name: 'top', kind: 'module', path: 'top',
    pathTokens: ['top'], children: [], signals: [], rawRef: null, _signalKeys: new Set<string>()
  };
  controller.renderComponentConnections(node);
  controller.renderComponentConnections(node);
  assert.equal(renders, 1, 'same node after layout');
  schematicBundleByPath.set('top', { schematic: { wires: [] } });
  controller.renderComponentConnections(node);
  assert.equal(renders, 2, 'schematic arrived after first render');
  const replacement = { ...node };
  controller.renderComponentConnections(replacement);
  assert.equal(renders, 3, 'same path in refreshed model');
  controller.renderComponentConnections(null);
  controller.renderComponentConnections(replacement);
  assert.equal(renders, 4, 're-entering after view was cleared');
});

test('schematic probes distinguish an unexposed IR net from a measured zero', () => {
  const reads: string[] = [];
  const inspector = createExplorerInspectorController({
    dom: {},
    state: { components: {} } as unknown as Parameters<typeof createExplorerInspectorController>[0]['state'],
    runtime: {
      irMeta: { widths: new Map([['pc', 16], ['core__pc', 16]]) },
      sim: {
        has_signal: name => name === 'pc',
        peek: name => { reads.push(name); return 0; }
      }
    },
    ...createNoopRenderers()
  });
  assert.equal(inspector.signalLiveValueByName('core__pc'), null);
  assert.equal(inspector.signalLiveValueByName('pc'), 0);
  assert.deepEqual(reads, ['pc']);
});

test('live signal rows share the exact schematic snapshot, including unexposed pins', () => {
  const reads: string[] = [];
  let rows: unknown[] = [];
  const model = buildComponentModel({ names: ['clk', 'pc', 'rx'] });
  const controller = createExplorerInspectorController({
    dom: {},
    state: { components: {} } as unknown as Parameters<typeof createExplorerInspectorController>[0]['state'],
    runtime: { sim: { peek(name) { reads.push(name); return 17; } } },
    ...createNoopRenderers(),
    renderComponentLiveSignalsView(_dom, data) {
      rows = (data.signals as { value: unknown }[]).map(row => row.value);
    }
  });
  controller.renderComponentLiveSignals(model.nodes.get(model.rootId!)!, new Map([['clk', 0], ['pc', null]]));
  assert.deepEqual(reads, ['rx']);
  assert.deepEqual(rows, [0, null, 17]);
});
