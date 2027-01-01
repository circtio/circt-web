import assert from 'node:assert/strict';
import test from 'node:test';
import { ActivitySampler } from '../../../../app/components/overview/lib/activity';
import { History } from '../../../../app/components/overview/lib/history';

function pins(values: Record<string, number>) {
  return { has_signal: (name: string) => Object.hasOwn(values, name), peek: (name: string) => values[name] };
}

test('retains brief I/O events and read strobes ending at an unchanged value exactly once', () => {
  const values = { speaker: 0, ram_addr: 0x400, ram_do: 3, ram_we: 0 };
  const sampler = new ActivitySampler('apple2', pins(values));
  const histories = (['input', 'display', 'sound'] as const).map(block => new History(block));
  const sample = (cycle: number) => {
    const batch = { key_cleared: true, text_dirty: true, speaker_toggles: 2 };
    const snapshot = sampler.sample(cycle, batch, cycle);
    for (const history of histories) history.observe(snapshot[history.source], cycle);
  };
  sample(0);
  for (const h of histories) assert.equal(h.path(), '');
  sample(1000);
  sample(1000);
  for (const h of histories) assert.equal(h.path(), 'M190 28v-10', h.source);

  const bus = new History('bus');
  const core = { data_addr: 32, data_re: 0, data_we: 0, data_rdata: 0 };
  const poll = new ActivitySampler('riscv', pins(core));
  bus.observe(poll.sample(0).bus, 0);
  core.data_re = 1;
  bus.observe(poll.sample(1).bus, 1);
  bus.observe(poll.sample(2).bus, 2);
  assert.ok(bus.path(), 'repeated polling of an unchanged byte must still expose the read strobe');
});

test('T1 reports physical pad events before the first valid processor clock', () => {
  const chip = { ready: 0, pad_events: 0, retired: 0 };
  const sampler = new ActivitySampler('sparc_t1', pins(chip));
  sampler.sample(0);
  chip.pad_events = 64;
  const cold = sampler.sample(0);
  assert.equal(cold.cpu.label, 'Pad events');
  assert.equal(cold.cpu.value, 64);
  assert.ok(cold.cpu.level > 0);
  chip.ready = 1;
  assert.equal(sampler.sample(1).cpu.label, 'W-stage samples');
  assert.equal(sampler.sample(1).cpu.level, 0);
  chip.retired = 4;
  assert.equal(sampler.sample(2).cpu.value, 4);
});
