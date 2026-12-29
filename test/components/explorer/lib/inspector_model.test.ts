import test from 'node:test';
import assert from 'node:assert/strict';

import {
  collectConnectionRows,
  findComponentSourceEntry,
  summarizeExpr,
  componentSignalLookup,
  resolveNodeSignalRef,
  collectExprSignalNames
} from '../../../../app/components/explorer/lib/inspector_model';

test('the inspector selects the bound module before the unspecialized source class', () => {
  const narrow = { module_name: 'invert__4', component_class: 'Invert', verilog_source: 'input [3:0] a' };
  const wide = { module_name: 'invert__8', component_class: 'Invert', verilog_source: 'input [7:0] a' };
  const state = { components: {
    sourceBundleByClass: new Map([['Invert', wide]]),
    sourceBundleByModule: new Map([['invert__4', narrow], ['invert__8', wide]])
  } } as unknown as Parameters<typeof findComponentSourceEntry>[0];
  const node = { name: 'small', rawRef: { component_class: 'Invert', name: 'invert__4' } } as unknown as Parameters<typeof findComponentSourceEntry>[1];
  assert.equal(findComponentSourceEntry(state, node), narrow);
});

test('explorer inspector model summarizeExpr handles core shapes', () => {
  assert.equal(summarizeExpr({ op: '+', left: { name: 'a' }, right: { value: 1, width: 8 } }), 'a + lit(1:8)');
  assert.equal(summarizeExpr({ selector: { name: 'sel' }, cases: [] }), 'mux(sel)');
  assert.equal(summarizeExpr(null), '-');
});

test('explorer inspector model resolveNodeSignalRef prefers lookup entries', () => {
  const signal = {
    name: 'clk',
    fullName: 'top.clk',
    liveName: 'top.clk',
    width: 1,
    kind: 'wire',
    direction: null,
    declaration: null
  };
  const ref = resolveNodeSignalRef({
    state: { components: {} } as unknown as Parameters<typeof resolveNodeSignalRef>[0]['state'],
    runtime: {},
    node: {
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
    lookup: new Map([['clk', signal]]),
    signalName: 'clk',
    width: 1
  });
  assert.deepEqual(ref, {
    name: 'clk',
    liveName: 'top.clk',
    width: 1,
    valueKey: 'top.clk'
  });
});

test('explorer inspector model collects unique expression signal names', () => {
  const names = collectExprSignalNames({
    left: { type: 'signal', name: 'a' },
    right: { type: 'signal', name: 'b' },
    nested: [{ type: 'signal', name: 'a' }]
  });
  assert.deepEqual(Array.from(names).sort(), ['a', 'b']);
});

test('explorer inspector model builds lookup across signal aliases', () => {
  const lookup = componentSignalLookup({
    signals: [{
      name: 'clk',
      fullName: 'top.clk',
      liveName: 'top.clk',
      width: 1,
      kind: 'wire',
      direction: null,
      declaration: null
    }]
  } as unknown as Parameters<typeof componentSignalLookup>[0]);
  assert.equal(lookup.has('clk'), true);
  assert.equal(lookup.has('top.clk'), true);
});

test('connection rows use declared bus widths and retain widths for unbound wires', () => {
  const wire = { from_pin_id: 'from', to_pin_id: 'to', direction: 'out', width: 1 };
  const schematic = {
    nets: [{ id: 'pc', name: 'pc_debug', width: 16 }, { id: 'bit', name: 'write_en', width: 1 }],
    wires: [
      { ...wire, net_id: 'pc', kind: 'assign_target' },
      { ...wire, net_id: 'bit', kind: 'assign_source' },
      { ...wire, signal: 'dout', width: 8 }
    ]
  };
  const state = {
    components: { schematicBundleByPath: new Map([['top', { schematic }]]) }
  } as unknown as Parameters<typeof collectConnectionRows>[0];
  const rows = collectConnectionRows(state, { path: 'top' } as Parameters<typeof collectConnectionRows>[1]);
  assert.deepEqual(rows.map(row => row.details), [
    'net=pc_debug dir=out w=16', 'net=write_en dir=out w=1', 'net=dout dir=out w=8'
  ]);
});
