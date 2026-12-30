import test from 'node:test';
import assert from 'node:assert/strict';
import type { ExplorerStateLike } from '../../../../app/components/explorer/lib/types';
import { attachHierarchySources } from '../../../../app/components/explorer/lib/hierarchy_source';
import { createExplorerStateSlice } from '../../../../app/components/explorer/state/slice';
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

test('RTL RV32 read inputs released before sampling are distinct from an observed zero', () => {
  const inspector = createExplorerInspectorController({
    dom: {},
    state: { components: {} } as unknown as Parameters<typeof createExplorerInspectorController>[0]['state'],
    runtime: {
      sim: { features: { sampledPins: true }, runner_kind: () => 'riscv', has_signal: () => true, peek: () => 0 }
    },
    ...createNoopRenderers()
  });
  assert.equal(inspector.signalLiveValueByName('inst_data'), null);
  assert.equal(inspector.signalLiveValueByName('data_rdata'), null);
  assert.equal(inspector.signalLiveValueByName('data_wdata'), 0);
  assert.equal(inspector.signalLiveValueByName('data_re'), 0);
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

test('sampled pin backends follow direct outputs across modules without guessing through logic or width changes', () => {
  const model = buildComponentModel({
    ir: {
      ports: ['audio', 'sample', 'flags', 'masked'].map(name => ({ name, width: 8, direction: 'out' })),
      assigns: [
        { target: 'audio', expr: { kind: 'signal', name: 'core.snd', width: 8 } },
        { target: 'sample', expr: { kind: 'signal', name: 'core.direct', width: 8 } },
        { target: 'flags', expr: { kind: 'signal', name: 'core.wide', width: 16 } },
        { target: 'masked', expr: { kind: 'op', name: 'core.bits', width: 8 } }
      ],
      children: [{
        name: 'core',
        ports: [{ name: 'snd', width: 8 }, { name: 'direct', width: 8 }, { name: 'wide', width: 16 }, { name: 'bits', width: 8 }],
        assigns: [{ target: 'snd', expr: { kind: 'signal', name: 'apu.left', width: 8 } }],
        children: [{ name: 'apu', ports: [{ name: 'left', width: 8 }] }]
      }]
    }
  });
  const pins = new Map([['audio', 13], ['core__direct', 23], ['sample', 63], ['flags', 9], ['masked', 35]]);
  const inspector = createExplorerInspectorController({
    dom: {},
    state: { components: { model } } as unknown as Parameters<typeof createExplorerInspectorController>[0]['state'],
    runtime: {
      sim: { features: { sampledPins: true }, has_signal: name => pins.has(name), peek: name => pins.get(name) }
    },
    ...createNoopRenderers()
  });
  assert.equal(inspector.signalLiveValueByName('core__apu__left'), 13);
  assert.equal(inspector.signalLiveValueByName('core__direct'), 23, 'native measurements take precedence');
  assert.equal(inspector.signalLiveValueByName('core__wide'), null);
  assert.equal(inspector.signalLiveValueByName('core__bits'), null);
  pins.delete('audio');
  assert.equal(inspector.signalLiveValueByName('core__apu__left'), null);
});

test('direct input connections are measured across nested ports on pin-only hardware', () => {
  const input = (name: string, width = 1) => ({ name, direction: 'in', width });
  const connection = (port_name: string, name: string) => ({
    port_name, direction: 'in', signal: { name, kind: 'signal', width: 1 }
  });
  const model = buildComponentModel({
    ir: {
      ports: [input('ps2_data')],
      instances: [{ name: 'keyboard', connections: [connection('din', 'ps2_data'), connection('word', 'ps2_data')] }],
      children: [{
        name: 'keyboard', ports: [input('din'), input('word', 8)],
        instances: [{ name: 'receive', connections: [connection('bit', 'din')] }],
        children: [{ name: 'receive', ports: [input('bit')] }]
      }]
    }
  });
  const inspector = createExplorerInspectorController({
    dom: {},
    state: { components: { model } } as unknown as Parameters<typeof createExplorerInspectorController>[0]['state'],
    runtime: { sim: { features: { sampledPins: true }, has_signal: name => name === 'ps2_data', peek: () => 1 } },
    ...createNoopRenderers()
  });
  assert.equal(inspector.signalLiveValueByName('keyboard__din'), 1);
  assert.equal(inspector.signalLiveValueByName('keyboard__receive__bit'), 1);
  assert.equal(inspector.signalLiveValueByName('keyboard__word'), null);
});

test('late source-backed assignments appear in the selected module connection list only', () => {
  const model = buildComponentModel({ ir: { name: 'shift', ports: [], instances: [] } });
  const node = model.nodes.get(model.rootId!)!;
  const state: ExplorerStateLike = createExplorerStateSlice();
  state.components.model = model;
  let rows: Array<{ source: string; target: string }> = [];
  const controller = createExplorerInspectorController({
    dom: {}, state, runtime: {}, ...createNoopRenderers(),
    renderComponentConnectionsView: (_dom, _meta, connections) => { rows = connections; }
  });
  controller.renderComponentConnections(node);
  assert.equal(rows.length, 0);
  attachHierarchySources(node, [{
    name: 'shift', line: 1, path: 'shift.sv', language: 'SystemVerilog', generated: true,
    text: 'module shift(input a, input b, output y); assign y = a ^ b; endmodule'
  }]);
  controller.renderComponentConnections(node);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].source, 'a, b');
  assert.equal(rows[0].target, 'y');
});
