import test from 'node:test';
import { missingWorkspaceAsset } from '../../../fixtures/workspace_assets';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createExplorerStateSlice } from '../../../../app/components/explorer/state/slice';
import { buildComponentModel } from '../../../../app/components/explorer/lib/model_utils';
import { normalizeComponentSourceBundle } from '../../../../app/components/source/lib/bundle_normalizers';
import { hasHierarchySource, hierarchySource, hierarchyInstance, hierarchySources, hierarchySourceLine, hierarchyDefinitionText } from '../../../../app/components/explorer/lib/hierarchy_source';
import { loadHierarchySources } from '../../../../app/components/explorer/services/hierarchy_sources';
import type { ExplorerStateLike } from '../../../../app/components/explorer/lib/types';

function asset(path: string) { return readFileSync(new URL('../../../../' + path, import.meta.url)); }
function readAsset(path: string) { return Promise.resolve(new Response(asset(path))); }
function machine(runnerPreset: string, irPath: string, source?: string) {
  const model = buildComponentModel({ ir: JSON.parse(asset('assets/' + irPath).toString()) });
  const state: ExplorerStateLike = { ...createExplorerStateSlice(), runnerPreset };
  state.components.model = model;
  if (source) {
    const bundle = normalizeComponentSourceBundle(JSON.parse(asset('assets/' + source).toString()))!;
    state.components.sourceBundle = bundle;
    state.components.sourceBundleByModule = bundle.byModule;
    state.components.sourceBundleByClass = bundle.byClass;
  }
  const nodes = [...model.nodes.values()];
  return { state, nodes, at: (path: string) => nodes.find(n => n.path === path)! };
}

test('AO486 modules use the original HDL, preserve file line numbers and navigate back to the exact instance', async () => {
  const { state, nodes, at } = machine('ao486', 'ao486/system_hierarchy.json');
  let fetches = 0;
  const read = (path: string) => { fetches++; return readAsset(path); };
  await Promise.all([loadHierarchySources(state, read), loadHierarchySources(state, read)]);
  assert.equal(fetches, 1);
  assert.deepEqual(nodes.filter(n => !hasHierarchySource(state, n)).map(n => n.path), []);
  assert.deepEqual(nodes.filter(n => n.parentId && !hierarchyInstance(state, n)).map(n => n.path), []);
  const shift = at('ao486.pipeline_inst.execute_inst.execute_shift_inst');
  assert.deepEqual(hierarchySources(state, shift).map(f => f.language), ['SystemVerilog', 'Ruby', 'Verilog']);
  const rtl = hierarchySource(state, shift)!;
  assert.equal(rtl.path, 'derived/ao486.sv');
  assert.equal(rtl.generated, true);
  assert.match(hierarchyDefinitionText(rtl), /^module execute_shift\b/);
  assert.doesNotMatch(hierarchyDefinitionText(rtl), /module execute_multiply\b/);
  const ruby = hierarchySource(state, shift, 'Ruby')!;
  assert.match(ruby.text.split('\n')[ruby.line - 1], /class ExecuteShift/);
  const rubyInstance = hierarchyInstance(state, shift, 'Ruby')!;
  assert.match(rubyInstance.text.split('\n')[rubyInstance.line - 1], /instance :execute_shift_inst, ExecuteShift/);
  const def = hierarchySource(state, shift, 'Verilog')!;
  assert.equal(def.reference, true);
  assert.equal(def.path, 'rtl/ao486/pipeline/execute_shift.v');
  assert.equal(def.language, 'Verilog');
  assert.equal(def.line, 29);
  assert.match(def.text.split('\n')[353], /assign e_shift_result/);
  assert.equal(hierarchySourceLine(def, 'e_shift_result'), 354, 'prefer signal driver to an earlier declaration');
  assert.equal(hierarchySourceLine(def, 'execute_shift_inst__e_shift_result'), 354);
  assert.equal(hierarchySourceLine(def, 'unrelated'), def.line);
  assert.equal(hierarchySourceLine(def, 362), 362);
  assert.equal(hierarchySourceLine(hierarchySource(state, at('uart1'))!, 'unmapped'), hierarchySource(state, at('uart1'))!.line);
  const instance = hierarchyInstance(state, shift, 'Verilog')!;
  assert.equal(instance.path, 'rtl/ao486/pipeline/execute.v');
  assert.equal(instance.line, 492);
  assert.equal(hierarchyInstance(state, at('top')), null);
  assert.equal(hierarchyInstance(state, at('mpu.uart_16550'))!.line, 88, 'search within the correct module in uart.v');
  assert.equal(hierarchyInstance(state, at('uart1.uart_16550'))!.line, 32);
  assert.equal(hierarchyInstance(state, at('cache.gcache[3].LRUram'))!.line, 564);
  const uart = at('mpu.uart_16550.u12');
  assert.match(hierarchySource(state, uart)!.path, /gh_register_ce.vhd$/i);
  assert.equal(hierarchySource(state, uart)!.language, 'VHDL');
  assert.equal(hierarchyInstance(state, uart)!.line, 527);
});

test('the standalone AO486 core exposes its compiled and raised sources down to RAM instances', async () => {
  const cpu = machine('ao486_cpu', 'ao486/hierarchy.json');
  await loadHierarchySources(cpu.state, readAsset);
  for (const node of cpu.nodes) {
    assert.equal(hierarchySource(cpu.state, node)?.language, 'SystemVerilog', node.path);
    assert.ok(hierarchySource(cpu.state, node, 'Ruby'), node.path);
    if (node.parentId) assert.ok(hierarchyInstance(cpu.state, node), node.path);
  }
});

test('SPARC source resolves independently for both cores', async () => {
  const dual = machine('sparc64', 'sparc64/hierarchy.json');
  await loadHierarchySources(dual.state, readAsset);
  assert.deepEqual(dual.nodes.filter(n => !hasHierarchySource(dual.state, n)).map(n => n.path), []);
  for (const core of ['sparc_0', 'sparc_1']) {
    const mux = dual.at(core + '.exu.irf.bw_r_irf_core.register00.mux4_1');
    assert.ok(mux, 'deep register-file mux must be reachable');
    assert.match(hierarchyDefinitionText(hierarchySource(dual.state, mux)!), /^module bw_r_irf_72_4x1_mux\b/);
    assert.ok(hierarchyInstance(dual.state, mux, 'Ruby'));
    const logic = dual.at(core + '.exu.alu.logic');
    const site = hierarchyInstance(dual.state, logic, 'SystemVerilog')!;
    assert.match(site.text.split('\n')[site.line - 1], /sparc_exu_alulogic logic_0/);
  }
  const rtl = hierarchySource(dual.state, dual.at('sparc_1.exu'))!;
  assert.equal(rtl.path, 'rtl/s1_top.sv');
  assert.match(hierarchyDefinitionText(rtl), /^module sparc_exu\b/);
  assert.ok(hierarchyDefinitionText(rtl).length < 100000);
  const ruby = hierarchySource(dual.state, dual.at('sparc_0.exu'), 'Ruby')!;
  assert.match(ruby.path, /raised\/T1-CPU\/exu\/sparc_exu\.rb$/);
  const exu = hierarchySource(dual.state, dual.at('sparc_1.exu'), 'Verilog')!;
  assert.match(exu.path, /sparc_exu.v$/);
  assert.match(exu.text.split('\n')[exu.line - 1], /module\s+sparc_exu/);
});

test('generated Ruby and Verilog support instance and definition links', {
  skip: missingWorkspaceAsset('assets/fixtures/apple2/ir/apple2_hier.json') || missingWorkspaceAsset('assets/fixtures/apple2/ir/apple2_sources.json')
}, () => {
  const apple = machine('apple2', 'fixtures/apple2/ir/apple2_hier.json', 'fixtures/apple2/ir/apple2_sources.json');
  const cpu = apple.at('cpu');
  assert.deepEqual(hierarchySources(apple.state, cpu).map(s => s.language), ['Ruby', 'Verilog']);
  const ruby = hierarchyInstance(apple.state, cpu, 'Ruby')!;
  assert.match(ruby.text.split('\n')[ruby.line - 1], /instance :cpu, CPU6502/);
  const verilog = hierarchyInstance(apple.state, cpu, 'Verilog')!;
  assert.match(verilog.text.split('\n')[verilog.line - 1], /apple2_cpu6502 cpu/);
  assert.equal(hasHierarchySource(apple.state, apple.nodes.find(n => n.kind === 'signal-group')!), false);
});

test('the five-stage RV32 pipeline carries the defining Ruby and Verilog for each module', async () => {
  const rv = machine('riscv_pipeline', 'rv32_pipeline/hierarchy.json', 'rv32_pipeline/sources.json');
  let requests = 0;
  await loadHierarchySources(rv.state, async path => { requests++; return readAsset(path); });
  assert.equal(requests, 0, 'the pipeline must be self-contained without single-cycle workspace assets');
  for (const node of rv.nodes) {
    const expected = node.kind === 'signal-group' ? [] : ['Ruby', 'Verilog'];
    assert.deepEqual(hierarchySources(rv.state, node).map(s => s.language), expected, node.path);
  }
  assert.match(hierarchySource(rv.state, rv.at('top'))!.path, /pipeline\/cpu.rb$/);
  assert.match(hierarchySource(rv.state, rv.at('if_id'))!.path, /pipeline\/if_id_reg.rb$/);
  assert.match(hierarchySource(rv.state, rv.at('alu'))!.path, /alu.rb$/);
  const single = machine('riscv_pipeline', 'rv32_pipeline/hierarchy.json');
  assert.equal(hasHierarchySource(single.state, single.at('top')), false);
});

test('never substitute the only bundle entry, an unavailable file or a previous runner for a missing definition', async () => {
  const custom = machine('generic', 'ao486/system_hierarchy.json');
  const entry = { module_name: 'different', verilog_source: 'module different(); endmodule' };
  custom.state.components.sourceBundle = { components: [entry], top: entry };
  custom.state.components.sourceBundleByModule.set('different', entry);
  await loadHierarchySources(custom.state, async () => assert.fail('a manual model must not trigger an archive fetch'));
  assert.equal(hasHierarchySource(custom.state, custom.at('top')), false);
  assert.equal(hasHierarchySource(custom.state, custom.at('cache')), false);
  const onboard = machine('ao486', 'ao486/system_hierarchy.json');
  await loadHierarchySources(onboard.state, async () => new Response('', { status: 404 }));
  assert.equal(hasHierarchySource(onboard.state, onboard.at('cache')), false);
  const stale = machine('sparc64', 'sparc64/hierarchy.json');
  const loading = loadHierarchySources(stale.state, readAsset);
  stale.state.components.model = custom.state.components.model;
  await loading;
  assert.equal(hasHierarchySource(stale.state, stale.at('top')), false);
});
