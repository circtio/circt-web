import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { renderUartTextGrid } from '../../../app/components/apple2/lib/uart_text';
import { buildComponentModel } from '../../../app/components/explorer/lib/model_utils';
import { pipelinePreset as preset } from '../../../app/components/rv32_pipeline/preset';
import { createWasmImportObject } from '../../../app/components/sim/controllers/runtime_controller';
import { validatePlan, verifyDigest } from '../../../app/components/sim/runtime/execution_plan';
import { WasmIrSimulator } from '../../../app/components/sim/runtime/wasm_ir_simulator';
import { createMachine } from '../../../app/components/sim/workers/machine';
import { parseIrMeta } from '../../../app/core/lib/ir_meta_utils';

const baseURL = new URL('../../../', import.meta.url).href;
const read = (path: string) => readFileSync(new URL(path, baseURL));
const ir = read(preset.simIrPath).toString();
const { names, clockCandidates } = parseIrMeta(ir);
const stagePins = {
  pc_reg: 'pc', if_id: 'pc_out', id_ex: 'pc_out', ex_mem: 'pc_plus4_out', mem_wb: 'pc_plus4_out'
};

test('all five RV32 stage registers expose their real PC pins in the hierarchy and schematic', () => {
  const hierarchy = parseIrMeta(read(preset.explorerIrPath).toString());
  const model = buildComponentModel({ ...hierarchy, liveSignalNames: names });
  const bundle = JSON.parse(read(preset.schematicPath).toString());
  assert.equal(bundle.runner, preset.id);
  for (const [path, pin] of Object.entries(stagePins)) {
    const alias = path + '__' + pin;
    const node = [...model.nodes.values()].find(n => n.path === path);
    assert.equal(node?.signals.find(s => s.name === pin)?.liveName, alias);
    const { schematic } = bundle.components.find((entry: { path: string }) => entry.path === path);
    assert.ok(schematic.nets.some((net: { live_name: string }) => net.live_name === alias));
    assert.ok(schematic.wires.length > 0);
  }
});

for (const [backend, binding] of Object.entries(preset.simulators)) {
  test(`RV32 ${backend} fills and flushes the pipeline, echoes UART input and resets`, async t => {
    const { rhdl_model } = JSON.parse(ir);
    const plan = read(rhdl_model.path);
    assert.equal(validatePlan(plan, rhdl_model), binding.model_id);
    const wasm = read(binding.path);
    verifyDigest(wasm, binding.sha256, 'RV32 ' + backend);
    const instance = new WebAssembly.Instance(new WebAssembly.Module(wasm), createWasmImportObject());
    const sim = new WasmIrSimulator(instance, ir, backend, 14, plan);
    t.after(() => sim.destroy());

    const execute = createMachine(sim, { preset, names, clocks: clockCandidates, baseURL });
    const { metadata, snapshot } = await execute({ type: 'boot' });
    assert.equal(metadata?.runner, 'riscv');
    assert.deepEqual(metadata.watches, preset.io.watchSignals);
    const slot = (name: string) => metadata.names.indexOf(name);
    const advance = async (count: number) => (await execute({ type: 'advance', count, clock: 'clk' })).snapshot!;
    const base = preset.defaultBin.offset;
    assert.equal(snapshot!.signals[slot('inst_addr')], base);
    const full = await advance(4);
    const stages = ['inst_addr', 'id_pc', 'ex_pc', 'mem_pc_plus4', 'wb_pc_plus4'];
    const pcs = stages.map(name => full.signals[slot(name)]);
    assert.deepEqual(pcs, [base + 16, base + 12, base + 8, base + 8, base + 4]);
    assert.deepEqual(Object.entries(stagePins).map(([path, pin]) => full.signals[slot(path + '__' + pin)]), pcs);
    assert.equal((await advance(1)).signals[slot('flush_if_id')], 1);
    assert.equal((await advance(3)).signals[slot('stall')], 1);
    const write = await advance(4);
    assert.equal(write.signals[slot('data_we')], 1);
    assert.equal(write.signals[slot('data_addr')], 0x10000000);
    assert.equal(write.signals[slot('data_wdata')], 'R'.charCodeAt(0));

    const banner = 'RV32  IF ID EX MEM WB\r\nUART TX  0123456789\r\nEcho > ';
    assert.equal(new TextDecoder().decode((await advance(400)).uart?.bytes), banner);
    await execute({ type: 'input', bytes: new TextEncoder().encode('\bAbZ\bc\r') });
    const echo = (await advance(224)).uart!.bytes;
    assert.equal(new TextDecoder().decode(echo), banner + 'AbZ\bc\r\nEcho > ');
    assert.match(renderUartTextGrid(echo), /Echo > Abc +\nEcho > /);

    const reset = await execute({ type: 'reset' });
    assert.equal(reset.snapshot!.signals[slot('inst_addr')], base);
    assert.equal(reset.snapshot!.uart?.length, 0);
    assert.equal(new TextDecoder().decode((await advance(40)).uart?.bytes), 'RV32');
  });
}
