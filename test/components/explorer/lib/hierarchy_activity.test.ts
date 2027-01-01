import assert from 'node:assert/strict';
import test from 'node:test';
import { buildComponentModel } from '../../../../app/components/explorer/lib/model_utils';
import { HierarchyActivity } from '../../../../app/components/explorer/lib/hierarchy_activity';

function board(values: Record<string, number>) {
  return {
    has_signal: (name: string) => Object.hasOwn(values, name),
    peek(name: string) {
      assert.ok(this.has_signal(name), name);
      return values[name];
    }
  };
}

test('only observed instance signals contribute to a block, even when names repeat', () => {
  const values = { left__q: 1, right__q: 0, top__q: 2, left__clk: 0, left__wide: 0, ghost: 2 };
  const model = buildComponentModel({
    ir: { children: ['left', 'right', 'other'].map(name => ({
      name, ports: [{ name: 'clk' }, { name: 'q', width: 8 }, { name: 'wide', width: 33 }, { name: 'ghost' }]
    })) }, liveSignalNames: Object.keys(values)
  });
  const activity = new HierarchyActivity('generic', board(values));
  activity.sample(model, 0);
  values.left__clk++;
  values.left__wide++;
  values.ghost++;
  activity.sample(model, 10);
  assert.equal(activity.get('left')?.path(), '');
  assert.equal(activity.get('other'), undefined);
  values.right__q++;
  activity.sample(model, 11);
  values.right__q--;
  activity.sample(model, 12);
  activity.sample(model, 12);
  assert.equal(activity.get('right')?.path(), 'M190 28v-14');
  assert.equal(activity.get('left')?.path(), '');
  activity.sample(model, 6200);
  assert.equal(activity.get('right')?.path(), '');
});

test('boards without internal ports retain measured events even before the hierarchy loads', () => {
  const values = { core0_pc_lo: 12, core1_pc_lo: 12, wb_count: 0 };
  const activity = new HierarchyActivity('sparc64', board(values));
  activity.sample(null, 0);
  values.core0_pc_lo = 16;
  values.wb_count = 1;
  activity.sample(null, 12);
  assert.ok(activity.get('sparc_0')?.path());
  assert.ok(activity.get('sparc_0.ifu')?.path());
  assert.equal(activity.get('sparc_1')?.path(), '');
  assert.ok(activity.get('os2wb_inst')?.path());
  assert.equal(activity.get('fpu_inst'), undefined);
  const next = new HierarchyActivity('sparc64', board(values));
  next.sample(null, 0);
  assert.equal(next.get('sparc_0')?.path(), '');
});

test('replacing a component model drops previous paths and sampled changes', () => {
  const values = { first__q: 0, second__q: 0 };
  const attach = (name: string) => buildComponentModel({
    ir: { children: [{ name, ports: [{ name: 'q', width: 8 }] }] }, liveSignalNames: Object.keys(values)
  });
  const sampler = new HierarchyActivity('generic', board(values));
  const first = attach('first');
  sampler.sample(first, 0);
  values.first__q++;
  sampler.sample(first, 100);
  assert.ok(sampler.active.has('first'));
  const revision = sampler.revision;
  sampler.sample(attach('second'), 110);
  assert.ok(!sampler.active.size && sampler.revision > revision);
  assert.equal(sampler.get('first'), undefined);
  assert.equal(sampler.get('second')?.path(), '');
});

test('T1 attributes a new writeback to the reporting core and each strand bit to its own core', () => {
  const values = { ready: 0, pad_events: 0, last_strand: 0, retired: 0, arrived: 0 };
  const activity = new HierarchyActivity('sparc_t1', board(values));
  activity.sample(null, 0);
  values.pad_events++;
  activity.sample(null, 10);
  assert.deepEqual([...activity.active], ['top']);
  values.ready = 1;
  values.last_strand = 29;
  values.retired += 3;
  activity.sample(null, 500);
  assert.deepEqual([...activity.active].sort(), ['sparc7', 'top']);
  values.last_strand = 6;
  activity.sample(null, 1000);
  assert.equal(activity.active.size, 0, 'a held writeback count is not a new instruction');
  values.retired++;
  values.arrived = 0x80000300;
  activity.sample(null, 1010);
  assert.deepEqual([...activity.active].sort(), ['sparc1', 'sparc2', 'sparc7', 'top']);
});

test('T1 retains per-core progress through a slow store drain without extending recent activity', () => {
  const values = { started: 0, arrived: 0, left: 0, good: 0, checked: 0 };
  const activity = new HierarchyActivity('sparc_t1', board(values));
  activity.sample(null, 0);
  assert.equal(activity.progress('sparc7'), undefined);
  values.started = 0xf0000001;
  values.arrived = 0x80000000;
  activity.sample(null, 50);
  assert.equal(activity.progress('sparc0'), '1/4 started');
  assert.equal(activity.progress('sparc7'), '1/4 arrived');
  assert.equal(activity.progress('sparc1'), undefined);
  values.left = 0xffffffff;
  activity.sample(null, 100);
  assert.equal(activity.progress('sparc7'), '4/4 released');
  values.good = 0xffffffff;
  activity.sample(null, 150);
  values.checked = 129;
  activity.sample(null, 9500);
  assert.deepEqual([...activity.active], ['top']);
  for (let i = 0; i < 8; i++) {
    assert.equal(activity.get('sparc' + i)?.path(), '');
    assert.equal(activity.progress('sparc' + i), '4/4 passed');
  }
  assert.equal(activity.progress('top'), undefined);
});

test('NVDLA reports the owning DMA, output and interrupt blocks for each layer', () => {
  const values = { reads: 0, writes: 0, layers_done: 0, irq: 0 };
  const activity = new HierarchyActivity('nvdla', board(values));
  activity.sample(null, 0);
  values.reads = 11;
  activity.sample(null, 100);
  assert.ok(activity.active.has('u_partition_c.u_NV_NVDLA_cdma'));
  assert.ok(activity.active.has('u_partition_c'));
  assert.ok(!activity.active.has('u_partition_p'));
  values.writes = 2;
  activity.sample(null, 600);
  assert.ok(activity.active.has('u_partition_p.u_NV_NVDLA_sdp'));
  assert.ok(activity.active.has('u_partition_p'));
  assert.ok(!activity.active.has('u_partition_c'));
  values.layers_done = 1; // irq is asserted at the end of all five layers
  activity.sample(null, 1100);
  assert.ok(activity.active.has('u_partition_o.u_NV_NVDLA_glb'));
  assert.ok(!activity.active.has('u_partition_p'));
  assert.equal(activity.get('u_partition_ma'), undefined, 'an AXI transfer does not measure a MAC');
});
