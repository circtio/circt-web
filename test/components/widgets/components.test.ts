import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createMachine, type Demo, type Machine } from '../../../widgets/machine';
import { isPreset, isView } from '../../../widgets/protocol';

function open(demo: Demo) {
  return createMachine(demo, async path => readFileSync(new URL('../../../' + path, import.meta.url)), true);
}

function input(m: Machine, name: string, value: number) {
  return m.apply({ type: 'control', name, value }).pins;
}

test('only known front-panel settings can select an experiment', () => {
  assert.ok(isPreset('cpu', 'hash'));
  assert.ok(isPreset('gameboy', 'fetch'));
  assert.ok(!isPreset('ram', 'fetch'));
  assert.ok(!isPreset('gameboy', '../pop.gb'));
  assert.ok(isView('cpu', 'inspect'));
  assert.ok(!isView('cpu', 'cutaway'));
});

test('register captures the byte on an enabled edge, holds it, and responds to reset', async () => {
  const m = await open('register');
  try {
    input(m, 'en', 1);
    assert.equal(input(m, 'd', 0x7e).q, 0);
    assert.equal(m.apply({ type: 'step' }).pins.q, 0x7e);
    input(m, 'en', 0);
    input(m, 'd', 1);
    assert.equal(m.apply({ type: 'step' }).pins.q, 0x7e);
    assert.equal(m.apply({ type: 'reset' }).pins.q, 0);
  } finally { m.close(); }
});

test('RAM writes on an edge, reads asynchronously and resets to a clean machine', async () => {
  const m = await open('ram');
  try {
    input(m, 'we', 1);
    input(m, 'addr', 25);
    assert.equal(input(m, 'din', 42).dout, 0);
    assert.equal(m.apply({ type: 'step' }).pins.dout, 42);
    assert.equal(input(m, 'addr', 12).dout, 0);
    input(m, 'we', 0);
    assert.equal(input(m, 'addr', 25).dout, 42);
    m.apply({ type: 'reset' });
    assert.equal(input(m, 'addr', 25).dout, 0);
  } finally { m.close(); }
});

test('8-bit ALU keeps signed overflow separate from carry and rejects invalid pin changes', async () => {
  const m = await open('alu');
  try {
    input(m, 'a', 127);
    input(m, 'b', 1);
    const { result, cout, overflow } = input(m, 'op', 0);
    assert.deepEqual([result, cout, overflow], [128, 0, 1]);
    const wrap = input(m, 'a', 255);
    assert.deepEqual([wrap.result, wrap.cout, wrap.overflow, wrap.zero], [0, 1, 0, 1]);
    assert.equal(input(m, 'a', -1).a, 255);
    assert.equal(input(m, 'op', 16).op, 0);
    assert.equal(input(m, 'result', 7).result, 0);
    assert.equal(input(m, 'op', 4).result, 254);
  } finally { m.close(); }
});

test('real forwarding and hazard units resolve priority, stalls, redirects and x0 independently', async () => {
  const m = await open('pipeline');
  try {
    const rows = Array.from({ length: 5 }, (_, i) => input(m, 'example', i));
    assert.deepEqual(rows.map(r => r.forward_a), [1, 2, 0, 0, 0]);
    assert.deepEqual(rows.map(r => r.stall), [0, 0, 1, 0, 0]);
    assert.deepEqual(rows.map(r => r.flush_if_id), [0, 0, 0, 1, 0]);
    assert.deepEqual(rows.map(r => r.flush_id_ex), [0, 0, 1, 1, 0]);
    assert.equal(input(m, 'example', 10).example, 4);
  } finally { m.close(); }
});
