import test from 'node:test';
import assert from 'node:assert/strict';
import { parseIrMeta } from '../../../../app/core/lib/ir_meta_utils';
import { buildComponentModel } from '../../../../app/components/explorer/lib/model_utils';
import { focusSystemComponent, resolveSystemFocus } from '../../../../app/components/explorer/lib/system_focus';
import type { ComponentModel } from '../../../../app/components/explorer/lib/types';

function open(model: ComponentModel, runner: string, target: string) {
  const components = { model, graphHighlightedSignal: null, graphSelectedId: 'previous' };
  let path = '';
  const opened = focusSystemComponent(components, runner, target, (id, showChildren) => {
    assert.equal(showChildren, true);
    assert.equal(id, resolveSystemFocus(model, runner, target));
    path = model.nodes.get(id)!.path;
  });
  assert.equal(opened, true);
  assert.equal(components.graphSelectedId, null);
  return { path, signal: components.graphHighlightedSignal };
}

test('overview links open actual expanded modules and use the selected instance’s own live names', () => {
  const names = ['cpu', 'keyboard', 'video_gen', 'speaker_toggle'];
  const model = buildComponentModel({
    ir: {
      children: names.map(name => ({ name, ports: [{ name: 'clk' }] })),
      instances: names.map(name => ({ instance_name: name }))
    },
    liveSignalNames: ['clk', 'cpu__clk']
  });
  assert.equal(model.nodes.size, 5, 'instance references do not shadow expanded modules');
  const cpu = model.nodes.get(resolveSystemFocus(model, 'apple2', 'cpu')!)!;
  assert.equal(cpu.signals[0].liveName, 'cpu__clk');
  for (const [target, path] of Object.entries({
    cpu: 'cpu', input: 'keyboard', display: 'video_gen', sound: 'speaker_toggle'
  })) assert.deepEqual(open(model, 'apple2', target), { path, signal: null });

  const gameboy = buildComponentModel({
    ir: { children: [{ name: 'gb_core', children: [{ name: 'cpu' }, { name: 'video_unit' }, { name: 'audio_unit' }] }] }
  });
  assert.equal(open(gameboy, 'gameboy', 'cpu').path, 'gb_core.cpu');
  assert.equal(open(gameboy, 'gameboy', 'display').path, 'gb_core.video_unit');
  assert.equal(open(gameboy, 'gameboy', 'sound').path, 'gb_core.audio_unit');
});

test('host peripherals focus the corresponding hardware port without inventing modules', () => {
  for (const [runner, target, name] of [
    ['cpu', 'memory', 'mem_addr'], ['mos6502', 'input', 'data_in'],
    ['apple2', 'memory', 'ram_addr'], ['gameboy', 'input', 'joystick'],
    ['gameboy', 'memory', 'ext_bus_addr'], ['riscv', 'display', 'data_wdata'],
    ['riscv_linux', 'input', 'data_rdata']
  ]) {
    const model = buildComponentModel({ names: [name] });
    assert.deepEqual(open(model, runner, target), {
      path: 'top', signal: { signalName: name, liveName: name, centerOnOpen: true }
    });
  }
});

test('custom designs expose real input and output ports and derived child paths', () => {
  const model = buildComponentModel(parseIrMeta(JSON.stringify({
    ports: [{ name: 'din', direction: 'in' }, { name: 'dout', direction: 'out' }],
    nets: [{ name: 'alu__sum' }]
  })));
  for (const [block, name] of [['input', 'din'], ['inputs', 'din'], ['display', 'dout'], ['outputs', 'dout']]) {
    assert.deepEqual(open(model, 'generic', block).signal, { signalName: name, liveName: name, centerOnOpen: true });
  }
  assert.equal(open(model, 'generic', 'cpu').path, 'alu');
  assert.equal(open(model, 'generic', 'internals').path, 'alu');
});

test('absent models and unknown components are safe during runner changes', () => {
  assert.equal(resolveSystemFocus(null, 'cpu', 'cpu'), null);
  assert.equal(focusSystemComponent({ model: null }, 'cpu', 'input', () => assert.fail()), false);
  const model = buildComponentModel({ names: ['clk'] });
  assert.deepEqual(open(model, 'apple2', 'display'), { path: 'top', signal: null });
  assert.deepEqual(open(model, 'cpu', 'memory'), { path: 'top', signal: null });
  assert.deepEqual(open(model, '__proto__', 'constructor'), { path: 'top', signal: null });
});
