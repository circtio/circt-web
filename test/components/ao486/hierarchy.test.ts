import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { buildRenderList, type SchematicElement } from '@circt/visualizer';
import { parseIrMeta } from '../../../app/core/lib/ir_meta_utils';
import { createExplorerInspectorController } from '../../../app/components/explorer/controllers/inspector_controller';
import { collectConnectionRows } from '../../../app/components/explorer/lib/inspector_model';
import { buildComponentModel } from '../../../app/components/explorer/lib/model_utils';
import { focusSystemComponent } from '../../../app/components/explorer/lib/system_focus';
import { blocksFor } from '../../../app/components/overview/lib/catalog';
import type { ComponentNode, ExplorerStateLike } from '../../../app/components/explorer/lib/types';

const load = (name: string) => parseIrMeta(readFileSync(new URL(`../../../assets/ao486/${name}.json`, import.meta.url), 'utf8'));
function explorer(prefix = '') {
  const pins = load(prefix + 'ports');
  const overrideMeta = { ...load(prefix + 'hierarchy'), liveSignalNames: pins.names };
  const model = buildComponentModel(overrideMeta);
  const top = model.nodes.get(model.rootId!)!;
  const state = { components: { model, overrideMeta } } as unknown as ExplorerStateLike;
  const noop = () => {};
  const inspector = createExplorerInspectorController({
    dom: {}, state, runtime: { irMeta: pins },
    renderComponentInspectorView: noop, renderComponentLiveSignalsView: noop,
    renderComponentConnectionsView: noop, clearComponentConnectionsView: noop
  });
  function graph(node: ComponentNode) {
    const elements = inspector.createSchematicElements(model, node, true) as SchematicElement[];
    return elements.map(element => element.data);
  }
  return { model, pins, top, state, inspector, graph };
}

const { model, pins, top, state, inspector, graph } = explorer();

test('AO486 exposes all hardware ports and only binds aliases of sampled wires', () => {
  assert.equal(top.name, 'ao486');
  assert.deepEqual(top.children.map(id => model.nodes.get(id)!.name),
    ['exception_inst', 'global_regs_inst', 'memory_inst', 'pipeline_inst']);
  assert.deepEqual(top.signals.filter(s => !s.liveName).map(s => [s.name, s.width]),
    [['trace_cs_cache', 64], ['trace_fetch_bytes', 64]]);
  assert.deepEqual(top.signals.flatMap(s => s.liveName || []).sort(), [...pins.names].sort());
  const nodes = new Map([...model.nodes.values()].map(node => [node.path, node]));
  const pin = (path: string, name: string) => nodes.get(path)!.signals.find(s => s.name === name)!.liveName;
  assert.equal(pin('pipeline_inst.write_inst', 'wr_eip'), 'trace_wr_eip');
  assert.equal(pin('exception_inst', 'wr_eip'), 'trace_wr_eip');
  assert.equal(pin('pipeline_inst.read_inst', 'io_read_data'), 'io_read_data');
  assert.equal(pin('memory_inst.avalon_mem_inst', 'avm_writedata'), 'avm_writedata');
  assert.equal(pin('memory_inst', 'avm_address'), null, 'the matching public pin includes the A20 gate');
  assert.equal(pin('pipeline_inst', 'cs_cache'), null);
  for (const node of nodes.values()) {
    const list = buildRenderList(inspector.createSchematicElements(model, node, true));
    for (const data of [...list.nets, ...list.wires]) {
      if (!data.liveName) continue;
      const width = pins.widths.get(data.liveName);
      assert.ok(width && width <= 32, data.liveName);
      assert.equal(data.signalWidth, width);
      assert.equal(data.bus, width > 1);
    }
  }
});

test('AO486 top-level graph follows the declared sibling wires and the A20 logic', () => {
  const rows = collectConnectionRows(state, top);
  assert.ok(rows.some(row => row.source === 'pipeline_inst.wr_eip' && row.target === 'exception_inst.wr_eip'));
  assert.ok(rows.every(row => row.source !== row.target && row.source !== '[object Object]'));
  const data = graph(top);
  const drivers = data.filter(e => e.kind === 'child-port' && e.signalName === 'pipeline_inst.wr_eip');
  assert.deepEqual(drivers.map(e => e.direction).sort(), ['in', 'out']);
  const gate = data.find(e => e.kind === 'assign-target' && e.signalName === 'avm_address')!.source;
  const inputs = data.filter(e => e.target === gate && e.kind === 'assign-source');
  assert.deepEqual(inputs.map(e => [e.signalName, e.liveName]), [
    ['memory_inst.avm_address', ''], ['a20_enable', 'a20_enable']
  ]);
});

test('each AO486 overview component focuses a rendered, sampled hardware pin', () => {
  const io = graph(top).filter(e => e.nodeRole === 'io');
  for (const target of ['cpu', 'memory', 'display', 'floppy', 'input']) {
    const opened = focusSystemComponent(state.components, 'ao486', target, (id, children) => {
      assert.equal(id, top.id);
      assert.equal(children, true);
    });
    assert.equal(opened, true);
    const focus = state.components.graphHighlightedSignal!;
    assert.ok(focus.liveName && io.some(e => e.signalName === focus.signalName && e.liveName === focus.liveName));
  }
});

test('the board map covers every system.v instance and opens each at a live HDL port', () => {
  const { pins, model, top: root, state: { components }, graph } = explorer('system_');
  assert.equal(root.name, 'system');
  const modules = root.children.map(id => model.nodes.get(id)!.name);
  assert.equal(modules.length, 17);
  assert.deepEqual(Object.keys(blocksFor('ao486')).sort(), [...modules, 'ddr'].sort());
  const blocks = {
    ao486: ['ao486', 'avm_address'], cache: ['cache', 'CPU_ADDR'], ddr: ['top', 'DDRAM_ADDR'],
    iobus: ['iobus', 'bus_address'], dma: ['dma', 'dma_2_ack'], pic: ['pic', 'interrupt_do'],
    pit: ['pit', 'irq'], rtc: ['rtc', 'irq'], vga: ['vga', 'vga_horiz_sync'],
    ide0: ['ide0', 'io_read'], ide1: ['ide1', 'io_read'], ps2: ['ps2', 'ps2_kbclk'],
    joystick: ['joystick', 'read'], sound: ['sound', 'sb_cs'], mpu: ['mpu', 'cs'],
    uart1: ['uart1', 'cs'], uart2: ['uart2', 'cs'],
    // Original shared links still reach the same devices.
    cpu: ['ao486', 'avm_address'], memory: ['cache', 'CPU_ADDR'],
    display: ['vga', 'vga_horiz_sync'], input: ['ps2', 'ps2_kbclk'], floppy: ['floppy', 'dma_req']
  };
  for (const [block, [path, port]] of Object.entries(blocks)) {
    assert.ok(focusSystemComponent(components, 'ao486', block, (id, children) => {
      assert.ok(children);
      assert.equal(model.nodes.get(id)?.path, path);
    }));
    const signal = components.graphHighlightedSignal!;
    assert.equal(signal.signalName, port);
    assert.ok(signal.liveName && pins.names.includes(signal.liveName), path + '.' + port);
    const node = [...model.nodes.values()].find(n => n.path === path)!;
    assert.ok(graph(node).some(e => e.nodeRole === 'io' && e.signalName === port && e.liveName === signal.liveName));
  }
  for (const node of model.nodes.values()) {
    for (const signal of node.signals) {
      if (signal.liveName) assert.equal(pins.widths.get(signal.liveName), signal.width, signal.liveName);
    }
  }
});
