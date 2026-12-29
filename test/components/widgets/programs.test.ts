import test from 'node:test';
import assert from 'node:assert/strict';
import { validOptions } from '../../../widgets/options';
import probes from '../../../widgets/models/probe_names.json';

test('a checkpoint must belong to the selected hardware program', () => {
  assert.equal(validOptions('cpu', { preset: 'x', checkpoint: 'fetch' }), false);
  assert.equal(validOptions('adder', { checkpoint: 'fetch' }), false);
  assert.equal(validOptions('cpu', { preset: 'wrap', checkpoint: '../image' }), false);
  assert.equal(validOptions('cpu', { preset: 'wrap' }), true);
  assert.equal(validOptions('cpu', { preset: 'checksum' }), true);
  assert.equal(validOptions('mos6502', { preset: 'checksum' }), true);
});

test('the schematic catalog includes PC updates and both sides of a memory write', () => {
  for (const name of ['pc_next', 'dec_instr_length', 'pc_update_en', 'decoder__pc_src', 'operand_lo']) {
    assert.ok(probes.cpu.includes(name), name);
  }
  for (const name of ['reg_a', 'reg_x', 'reg_sp', 'reg_p', 'data_out']) {
    assert.ok(probes.mos6502.includes(name), name);
  }
});

import { readFile } from 'node:fs/promises';
import { createMachine } from '../../../widgets/machine';
import { runChecks } from '../../../widgets/checks';
import { books, accepts } from '../../../widgets/books/catalog';
import { restore } from '../../../widgets/books/replay';
import { embedCode, parseInputs } from '../../../widgets/options';

const read = async (path: string) => readFile(new URL('../../../' + path, import.meta.url));

test('links round trip the checkpoint, a live time override, and only the selected program inputs', () => {
  const options = { view: 'inspect' as const, preset: 'wrap', checkpoint: 'write', inputs: 'immediate=0,entry=65533', tick: '0' };
  assert.match(embedCode('/', 'cpu', options), /checkpoint="write" tick="0" inputs="immediate=0,entry=65533"/);
  assert.match(embedCode('/', 'cpu', options, 'iframe'), /checkpoint=write&amp;tick=0&amp;inputs=immediate%3D0%2Centry%3D65533/);
  for (const tick of ['29', '1e1', '1.2', '-1', '1"onclick']) assert.equal(validOptions('cpu', { ...options, tick }), false);
  for (const inputs of ['lhs=1', 'entry=65535', 'destination=15', 'entry=0', 'immediate=-1', 'immediate=256',
    'immediate=true', 'immediate=2,immediate=3', 'immediate=1,other=0']) {
    assert.equal(parseInputs('cpu', inputs, 'wrap'), null, inputs);
  }
  assert.equal(validOptions('cpu', { ...options, checkpoint: 'stack' }), false);
  assert.equal(validOptions('cpu', { ...options, preset: 'checksum' }), false);
  assert.equal(validOptions('cpu', { preset: 'hash', tick: '2' }), false);
  assert.equal(validOptions('cpu', { preset: 'checksum', inputs: 'check_byte=255' }), true);
  assert.equal(validOptions('cpu', { preset: 'checksum', tick: '1053' }), false);
  assert.equal(validOptions('cpu', { preset: 'checksum', checkpoint: 'pixel', tick: '1053' }), true);
  assert.equal(validOptions('cpu', { preset: 'checksum', checkpoint: 'pixel', inputs: 'program=0', tick: '1053' }), false);
  assert.equal(validOptions('cpu', { preset: 'checksum', inputs: 'program=1', tick: '1053' }), true);
});

for (const book of books) {
  const { id, preset, demo, limit, checkpoints, inputs } = book;
  test(id + ' opens every chapter on the real model and restores the same bounded trace after edits', { timeout: 60_000 }, async () => {
    assert.equal(new Set(checkpoints.map(p => p.id)).size, checkpoints.length);
    assert.equal(new Set(inputs.map(input => input.name)).size, inputs.length);
    assert.ok(inputs.length && book.tests.length >= 3);
    const board = await createMachine(demo, read, true, preset);
    try {
      for (const point of checkpoints) {
        const msg = id + '/' + point.id;
        assert.match(point.id, /^[a-z][a-z0-9-]*$/);
        assert.ok(point.tick >= 0 && point.tick <= limit && point.label.length > 0, msg);
        assert.ok(point.probes.length >= 3 && Object.keys(point.expect).length > 0, msg);
        const group = { preset, view: 'inspect' as const, checkpoint: point.id, probes: point.probes.join(',') };
        assert.ok(validOptions(demo, group), msg);
        const actual = restore(board, book, point.id);
        assert.equal(actual.ticks, point.tick, msg);
        for (const [key, value] of Object.entries(point.expect)) {
          assert.equal(actual.pins[key], value, msg + ' ' + key);
        }
        for (const pin of point.probes) assert.ok(Number.isInteger(actual.pins[pin]), msg + ' missing ' + pin);
        assert.ok(actual.trace?.length && actual.trace.length <= 64, msg);
        for (const [n, row] of actual.trace.entries()) {
          assert.equal(row.ticks, point.tick - actual.trace.length + n + 1, msg);
          assert.ok(!row.pixels && !row.trace, msg);
        }
        for (const input of inputs) {
          assert.match(input.name, /^[a-z][a-z0-9_]*$/);
          assert.ok(accepts(input, input.value));
          assert.equal(actual.pins[input.name], point.inputs?.[input.name] ?? input.value, msg + ' ' + input.name);
        }
        const field = inputs.find(i => !i.visibleWhen || Object.entries(i.visibleWhen).every(([k,v]) => actual.pins[k] === v))!;
        const edited = field.choices ? field.choices.find(([n]) => n !== actual.pins[field.name])![0] :
          field.max !== actual.pins[field.name] ? field.max : field.min;
        const changed = board.apply({ type: 'control', name: field.name, value: edited });
        assert.equal(changed.pins[field.name], edited, msg);
        assert.deepEqual(restore(board, book, point.id), actual, msg + ' restore');
        if (point.tick > 0) {
          const back = board.apply({ type: 'control', name: 'seek', value: point.tick - 1 });
          assert.equal(back.ticks, point.tick - 1);
          assert.deepEqual(board.apply({ type: 'step' }), actual, msg + ' back/step');
        }
      }
      const last = checkpoints.at(-1)!;
      const before = board.current();
      const checks = await runChecks(demo, preset, read, last.id);
      assert.ok(checks.some(row => row.label === last.label && row.ticks === last.tick));
      assert.ok(checks.every(row => row.actual === row.expected), id + ' independent tests');
      assert.deepEqual(board.current(), before, id + ' live instance preserved');
    } finally { board.close(); }
  });
}

// Keep each board's event-level checks beside the Ruby image they exercise.
// These cover alternate inputs and intermediate cycles between chapters.
for (const { id } of books) {
  test(id + ' board-specific clock, I/O and replay checks', { timeout: 60_000 }, async () => {
    await import('../../../widgets/books/' + id + '/test.ts');
  });
}
