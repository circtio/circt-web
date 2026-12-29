import test from 'node:test';
import assert from 'node:assert/strict';
import { parseInputs, embedCode } from '../../../widgets/options';
import { Samples } from '../../../widgets/samples';

test('embed options validate fixed inputs, titles and published query strings', () => {
  assert.deepEqual(parseInputs('alu', 'a=255,b=0,cin=1'), { a: 255, b: 0, cin: 1 });
  assert.deepEqual(parseInputs('riscv', 'lhs=-1024'), { lhs: -1024 });
  for (const bad of ['b=256', 'a=0.1', 'a=0,b=-1', 'url=data:text/plain', 'a=0,a=2', '__proto__=0']) {
    assert.equal(parseInputs('alu', bad), null);
  }
  assert.equal(parseInputs('gates', 'a=5'), null);
  const frame = embedCode('https://host/embed/v1/', 'cpu', { view: 'inspect', preset: 'x' }, 'iframe');
  assert.match(frame, /demo=cpu&amp;view=inspect&amp;preset=x/);
  assert.match(frame, /8-bit CPU simulator/);
  assert.match(embedCode('https://host/embed/v1/', 'ram', { inputs: 'din=255' }), /inputs="din=255"/);
  assert.throws(() => embedCode('/', 'cpu', { preset: '"onload=' }));
});

test('copied probes are ordered, unique, limited to eight, and checked against the circuit', () => {
  const options = { view: 'inspect' as const, probes: 'mem_addr,mem_write_en,mem_data_out', probe: 'mem_write_en' };
  assert.match(embedCode('/', 'cpu', options), /probes="mem_addr,mem_write_en,mem_data_out" probe="mem_write_en"/);
  assert.match(embedCode('/', 'cpu', options, 'iframe'), /probes=mem_addr%2Cmem_write_en%2Cmem_data_out&amp;probe=mem_write_en/);
  for (const probes of ['pc_out,pc_out', 'acc_out,', 'debug_pc', '__proto__', 'bad"attr',
    'acc_out,state_out,alu__a,alu__b,alu__cout,alu__result,pc_out,mem_addr,zero']) {
    assert.throws(() => embedCode('/', 'cpu', { view: 'inspect', probes }));
  }
  assert.throws(() => embedCode('/', 'cpu', { probes: 'pc_out' }));
  assert.throws(() => embedCode('/', 'cpu', { ...options, probe: 'pc_out' }));
  assert.throws(() => embedCode('/', 'cpu', { view: 'inspect', probe: 'constructor' }));
  assert.throws(() => embedCode('/', 'adder', { view: 'inspect', probes: 'a,b' }));
  assert.match(embedCode('/', 'adder', { view: 'inspect', probe: 'cout' }), /probe="cout"/);
});

test('probes keep a bounded trace without pixel buffers, nested snapshots or duplicate releases', () => {
  const history = new Samples('gameboy');
  const sample = (ticks: number) => ({ ticks, pins: { pc: ticks }, pixels: new Uint8Array(160*144) });
  history.record({ ...sample(2), trace: [sample(1), sample(2)] });
  history.record(sample(2));
  assert.deepEqual(history.rows, [{ ticks: 1, pins: { pc: 1 } }, { ticks: 2, pins: { pc: 2 } }]);
  for (let i = 3; i <= 68; i++) history.record(sample(i));
  assert.equal(history.rows.length, 64);
  assert.equal(history.rows[0].ticks, 5);
  history.record(sample(0));
  assert.equal(history.rows.length, 1);
});
test('trace CSV keeps the hardware timebase, zeros and unknown observations', () => {
  const trace = new Samples('gameboy');
  trace.record({ ticks: 5, pins: { addr: 0, internal: 10 } });
  trace.record({ ticks: 9, pins: { addr: 42, data: 0 } });
  assert.equal(trace.csv(['addr', 'data']), 'dot,addr,data\r\n5,0,\r\n9,42,0\r\n');
});
