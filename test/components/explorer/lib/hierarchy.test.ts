import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { missingWorkspaceAsset } from '../../../fixtures/workspace_assets';
import { buildComponentModel } from '../../../../app/components/explorer/lib/model_utils';
import { systemDestination } from '../../../../app/components/explorer/lib/system_focus';
import {
  hierarchyBlocks, hierarchyLabel, hierarchyLevel, hierarchyPath, hierarchySearch, hierarchyTotals
} from '../../../../app/components/explorer/lib/hierarchy';

function hardware(path: string) {
  const ir = JSON.parse(readFileSync(new URL('../../../../assets/' + path, import.meta.url), 'utf8'));
  return buildComponentModel({ ir });
}

test('board, CPU, pipeline and execution blocks are the elaborated hierarchy in diagram order', () => {
  const model = hardware('ao486/system_hierarchy.json');
  const board = model.nodes.get(model.rootId!)!;
  const devices = hierarchyBlocks(model, board);
  const [cpu, cache, bus] = devices;
  assert.equal(devices.length, 17, 'external DDR is an interface on system.v, never a synthetic module');
  assert.deepEqual([board, cpu, cache, bus].map(hierarchyLabel), ['AO486 board', 'AO486 CPU', 'L2 cache', 'I/O bus']);
  assert.equal(hierarchyLevel(model, cpu), 'system');
  const groups = hierarchyBlocks(model, cpu);
  assert.deepEqual(groups.map(hierarchyLabel), ['Pipeline', 'Memory', 'Global registers', 'Exceptions']);
  const stages = hierarchyBlocks(model, groups[0]);
  assert.deepEqual(stages.map(hierarchyLabel), ['Fetch', 'Decode', 'Microcode', 'Read', 'Execute', 'Writeback']);
  const units = hierarchyBlocks(model, stages[4]);
  assert.deepEqual(units.map(hierarchyLabel), ['Shift', 'Multiply', 'Divide', 'Offset', 'Commands']);
  assert.equal(hierarchyLevel(model, units[0]), 'micro');
  assert.equal(units[0].path, 'ao486.pipeline_inst.execute_inst.execute_shift_inst');
  assert.deepEqual(hierarchyPath(model, units[0]), [board, cpu, groups[0], stages[4], units[0]]);
  assert.equal(hierarchyBlocks(model, groups[1]).length, 10, 'all memory units remain reachable');
  assert.deepEqual(hierarchyTotals(model), { instances: 517, modules: 168 });
  const visit = (node = board) => {
    const children = hierarchyBlocks(model, node);
    assert.deepEqual(children.map(c => c.id).sort(), [...node.children].sort());
    for (const child of children) visit(child);
  };
  visit();
});

test('search finds real instance paths, modules and pins across every branch', () => {
  const model = hardware('ao486/system_hierarchy.json');
  assert.deepEqual(hierarchySearch(model, 'execute_shift_inst').map(node => node.name), ['execute_shift_inst']);
  assert.ok(hierarchySearch(model, 'L2 cache').some(node => node.name === 'cache'));
  assert.ok(hierarchySearch(model, 'e_shift_result').some(node => node.name === 'execute_shift_inst'));
  assert.deepEqual(hierarchySearch(model, 'unconnected_missing'), []);
  const dual = hardware('sparc64/hierarchy.json');
  assert.deepEqual(hierarchySearch(dual, 'sparc_exu').slice(0, 2).map(node => node.path).sort(), ['sparc_0.exu', 'sparc_1.exu']);
});

test('flat designs, signal groups and unrelated module names keep their actual identity', () => {
  const model = buildComponentModel({ ir: { name: 'system' }, names: ['clk', 'soc__cpu__pc', 'io__device__irq'] });
  const root = model.nodes.get(model.rootId!)!;
  assert.notEqual(hierarchyLabel(root), 'AO486 board');
  assert.deepEqual(hierarchyBlocks(model, root).map(n => n.name), ['io', 'soc']);
  assert.deepEqual(hierarchySearch(model, 'irq').map(n => n.path), ['io.device']);
});

test('the generated Apple II model ranks the device before a matching pin',
  { skip: missingWorkspaceAsset('assets/fixtures/apple2/ir/apple2_hier.json') }, () => {
  const apple = hardware('fixtures/apple2/ir/apple2_hier.json');
  assert.deepEqual(hierarchyTotals(apple), { instances: 10, modules: 10 });
  assert.equal(hierarchySearch(apple, 'keyboard')[0].name, 'keyboard', 'prefer a label match over a signal match');
});

test('CPU-only designs start at microarchitecture, without a fictitious device tier', () => {
  for (const path of [
    'ao486/hierarchy.json', 'rv32_pipeline/hierarchy.json', 'fixtures/mos6502/ir/mos6502_hier.json',
    'fixtures/cpu/ir/cpu_hier.json', 'fixtures/riscv/ir/riscv_hier.json'
  ]) {
    if (missingWorkspaceAsset('assets/' + path)) continue;
    const model = hardware(path);
    const root = model.nodes.get(model.rootId!)!;
    assert.equal(hierarchyLevel(model, root), 'system');
    for (const child of hierarchyBlocks(model, root)) assert.equal(hierarchyLevel(model, child), 'micro', path);
  }
});

test('all eight T1 cores fit on the first diagram page, ahead of buffers and repeaters', () => {
  const model = hardware('processors/sparc_t1/hierarchy.json');
  const blocks = hierarchyBlocks(model, model.nodes.get(model.rootId!)!);
  assert.deepEqual(blocks.slice(0, 8).map(n => n.path), Array.from({ length: 8 }, (_, n) => 'sparc' + n));
  assert.equal(blocks.length, model.nodes.get(model.rootId!)!.children.length);
});

test('processor overview meters open the elaborated blocks that own those observations', () => {
  for (const [runner, meters] of Object.entries({
    sparc_t2: { cpu: 'spc', bus: 'spc.pku' },
    a2o: { cpu: 'c0', bus: 'n0', memory: 'n0' },
    boom: { cpu: 'core', bus: 'tlMasterXbar' },
    nvdla: { cpu: 'u_partition_o.u_NV_NVDLA_csb_master', bus: 'u_partition_o.u_NV_NVDLA_mcif',
      memory: 'u_partition_o.u_NV_NVDLA_mcif', display: 'u_partition_o' }
  })) {
    const model = hardware('processors/' + runner + '/hierarchy.json');
    for (const [meter, expected] of Object.entries(meters)) {
      assert.equal(systemDestination(model, runner, meter)?.node.path, expected, runner + ' ' + meter);
    }
  }
});
