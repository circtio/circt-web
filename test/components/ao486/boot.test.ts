import assert from 'node:assert/strict';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { bootFiles, bootSectors, reachedPrompt } from '../../../app/components/ao486/boot_progress';
import { fetchBootMedia, firmware, mediaPath, validateMedia } from '../../../app/components/ao486/media';
import { ao486CpuPreset, ao486Preset, selectAo486Preset } from '../../../app/components/ao486/preset';
import { createWasmImportObject } from '../../../app/components/sim/controllers/runtime_controller';
import { readExecutionPlan, verifyDigest } from '../../../app/components/sim/runtime/execution_plan';
import { WasmIrSimulator } from '../../../app/components/sim/runtime/wasm_ir_simulator';
import { createMachine } from '../../../app/components/sim/workers/machine';
import { writeMedia } from '../../../tools/ao486/media';
import { hasBundledAo486 } from '../../../tools/bundled_simulators';
import { webRoot } from '../../../tools/paths';

function blankMedia() {
  return { boot0: new Uint8Array(65536), boot1: new Uint8Array(32768), disk: new Uint8Array(1474560) };
}

test('AO486 links select the requested board and retain the startup-key option when switching', () => {
  assert.equal(selectAo486Preset('?runner=ao486&demo=dos'), ao486Preset);
  assert.equal(selectAo486Preset('?runner=ao486_system'), ao486Preset);
  assert.equal(selectAo486Preset('?board=custom'), ao486Preset);
  assert.equal(selectAo486Preset('?runner=ao486&demo=dos&board=cpu'), ao486CpuPreset);
  assert.equal(selectAo486Preset('?runner=ao486_cpu'), ao486CpuPreset);
  assert.equal(ao486Preset.simulators.verilator.path, './assets/pkg/ao486_system.wasm');
  assert.equal(ao486Preset.io.api, 'ao486_system');
  assert.equal(ao486Preset.io.keyboard.mode, 'ps2');
  assert.equal(ao486CpuPreset.io.api, 'ao486');
  for (const search of ['?runner=ao486', '?runner=ao486_system', '?runner=ao486_cpu', '?board=cpu']) {
    const preset = selectAo486Preset(search);
    assert.equal(preset.autoStartupKey, true);
    assert.deepEqual(selectAo486Preset(search + '&startupKey=off'), { ...preset, autoStartupKey: false });
  }
  const legacy = '?runner=ao486&board=cpu&startupKey=off';
  assert.deepEqual(selectAo486Preset(legacy, 'ao486'), { ...ao486Preset, autoStartupKey: false });
  assert.deepEqual(selectAo486Preset('?runner=ao486_system', 'ao486_cpu'), ao486CpuPreset);
});

test('the AO486 build identifies its raised CPU, diagram and public trace pins', () => {
  const { simIrPath, simulators: { verilator } } = ao486CpuPreset;
  const provenance = readFileSync(join(webRoot, 'assets/ao486/provenance.json'));
  verifyDigest(provenance, verilator.provenance, 'AO486 provenance');
  const source = JSON.parse(provenance.toString());
  assert.deepEqual([source.top, source.frontend, source.lowering], ['ao486', 'ruby', 'firrtl']);
  assert.equal(source.construction, 'circt.construction.v2');
  assert.ok(source.modules > 1);
  for (const key of ['ruby', 'firrtl', 'mlir', 'verilog']) assert.match(source[key], /^[0-9a-f]{64}$/);
  verifyDigest(readFileSync(join(webRoot, ao486CpuPreset.explorerIrPath)), verilator.hierarchy, 'AO486 hierarchy');
  const { ports } = JSON.parse(readFileSync(join(webRoot, simIrPath), 'utf8'));
  for (const name of ['trace_rd_eip', 'trace_exe_eip', 'trace_exc_eip', 'trace_exc_vector']) {
    assert.ok(ports.some((pin: { name: string }) => pin.name === name), name);
  }

  const full = ao486Preset.simulators.verilator;
  const system = readFileSync(join(webRoot, 'assets/ao486/system_provenance.json'));
  verifyDigest(system, full.provenance, 'AO486 system provenance');
  verifyDigest(readFileSync(join(webRoot, ao486Preset.explorerIrPath)), full.hierarchy, 'AO486 system diagram');
  const record = JSON.parse(system.toString());
  const { abi, ...cpu } = source;
  assert.deepEqual(record.cpu, cpu);
  assert.equal(record.abi.generated['ao486.sv'], cpu.verilog);
  assert.ok(!Object.keys(record.abi.generated).some(name => name.startsWith('rtl/ao486/')));
});

test('system.v boots a reset-vector program from DDR and drives the HDL I/O bus without DOS media', async t => {
  const { simIrPath, simulators: { verilator } } = ao486Preset;
  const ir = readFileSync(join(webRoot, simIrPath), 'utf8');
  const pins = JSON.parse(ir);
  const fetch = async () => { throw new Error('A fixed board must not request an IR plan'); };
  assert.equal(await readExecutionPlan(pins, verilator, fetch), undefined);
  const mod = new WebAssembly.Module(readFileSync(join(webRoot, verilator.path)));
  const sim = new WasmIrSimulator(new WebAssembly.Instance(mod, createWasmImportObject()), ir, 'verilator');
  t.after(() => sim.destroy());
  const pcMedia = blankMedia();
  // MOV AL,5Ah / OUT 80h,AL / HLT. Observe port 80h on the far side of iobus.
  const program = [0xb0, 0x5a, 0xe6, 0x80, 0xf4];
  pcMedia.boot0.set(program, 0xfff0);
  const execute = createMachine(sim, { preset: ao486Preset, pcMedia, names: [], clocks: ['clk_sys'], baseURL: '' });
  const { metadata } = await execute({ type: 'boot' });
  assert.equal(metadata?.runner, 'ao486');
  assert.equal(metadata?.io.ioConfig.api, 'ao486_system');
  assert.deepEqual(metadata!.names, pins.ports.map((p: { name: string }) => p.name));
  const slot = (name: string) => metadata!.names.indexOf(name);
  for (const releaseCycles of [undefined, 1]) {
    const { snapshot, execution } = await execute({ type: 'advance', count: 4096, clock: 'clk_sys' });
    assert.equal(execution?.cycles_run, 4096);
    assert.ok(snapshot!.signals[slot('ddram_reads')] > 0);
    assert.equal(snapshot!.signals[slot('bios_post_code')], 0x5a);
    const read = await execute({ type: 'read', mapped: true, offset: 0xffff0, length: program.length });
    assert.deepEqual([...read.bytes!], program);
    const page = await execute({ type: 'screen', mapped: true, offset: 0xb8000, length: 4000 });
    assert.equal(page.bytes?.length, 4002);
    assert.equal((await execute({ type: 'write', address: 0, mapped: true, value: 1 })).ok, false);
    assert.equal((await execute({ type: 'load', offset: 0, bytes: Uint8Array.of(1), rom: false })).ok, false);
    assert.equal((await execute({ type: 'resetVector', address: 0 })).ok, false);
    const input = await execute({ type: 'input', bytes: Uint8Array.of(65, 13) });
    assert.equal(input.snapshot!.signals[slot('keyboard_count')], 2);
    const reset = await execute({ type: 'reset', releaseCycles });
    for (const name of ['ddram_reads', 'bios_post_code', 'keyboard_count', 'startup_key_sent', 'config_ticks']) {
      assert.equal(reset.snapshot!.signals[slot(name)], 0, name);
    }
  }
});

test('the CPU-only worker executes a tiny real-mode program without external media', async t => {
  const { simIrPath, simulators: { verilator } } = ao486CpuPreset;
  const ir = readFileSync(join(webRoot, simIrPath), 'utf8');
  const pins = JSON.parse(ir);
  const fetch = async () => { throw new Error('A fixed CPU should never request a saved IR plan'); };
  assert.equal(await readExecutionPlan(pins, verilator, fetch), undefined);
  await assert.rejects(readExecutionPlan({ ...pins, ports: [] }, verilator, fetch), /digest mismatch/);

  const mod = new WebAssembly.Module(readFileSync(join(webRoot, verilator.path)));
  const sim = new WasmIrSimulator(new WebAssembly.Instance(mod, createWasmImportObject()), ir, 'verilator');
  t.after(() => sim.destroy());
  const pcMedia = blankMedia();
  // At reset, set ES = B800h and store a white-on-blue 'A' at ES:0.
  pcMedia.boot0.set([0xb8, 0, 0xb8, 0x8e, 0xc0, 0x26, 0xc7, 6, 0, 0, 0x41, 0x1f, 0xf4], 0xfff0);
  const execute = createMachine(sim, { preset: ao486CpuPreset, pcMedia, names: [], clocks: ['clk'], baseURL: '' });
  const { metadata } = await execute({ type: 'boot' });
  assert.equal(metadata?.runner, 'ao486');
  assert.equal(metadata?.io.ioConfig.api, 'ao486');
  const keys = metadata!.names.indexOf('keyboard_count');
  assert.ok(keys >= 0);
  const screen = async () => (await execute({ type: 'screen', mapped: true, offset: 0xb8000, length: 4000 })).bytes!;
  for (const releaseCycles of [undefined, 1]) {
    assert.equal((await screen())[0], 0);
    const { execution } = await execute({ type: 'advance', count: 512, clock: 'clk' });
    assert.equal(execution?.cycles_run, 512);
    assert.deepEqual([...(await screen()).subarray(0, 2)], [0x41, 0x1f]);
    assert.equal((await execute({ type: 'write', address: 0xffff0, mapped: true, value: 0 })).ok, false);
    assert.equal((await execute({ type: 'input', bytes: Uint8Array.of(86, 13) })).snapshot?.signals[keys], 2);
    assert.equal((await execute({ type: 'reset', releaseCycles })).snapshot?.signals[keys], 0);
  }
});

test('the CPU-only worker preserves startup key policy and rearms it on reset', async t => {
  const { simIrPath, simulators: { verilator } } = ao486CpuPreset;
  const ir = readFileSync(join(webRoot, simIrPath), 'utf8');
  const mod = new WebAssembly.Module(readFileSync(join(webRoot, verilator.path)));
  const pcMedia = blankMedia();
  const { disk, boot0 } = pcMedia;
  disk.set([0, 2, 1, 1, 0, 2, 224, 0, 64, 11, 240, 9, 0], 11);
  const root = 19 * 512;
  disk.set(new TextEncoder().encode('CONFIG  SYS'), root);
  disk[root + 26] = 2;
  disk[root + 29] = 2;
  // Far jump. Invoke the legacy INT 13h bridge for sector 33, then poll
  // INT 16h. The guest never loads any software from the real DOS image.
  boot0.set([0xea, 0, 0, 0, 0xf0], 0xfff0);
  const out = (port: number, value: number) => [0xba, port & 255, port >> 8, 0xb8, value & 255, value >> 8, 0xef];
  boot0.set([...out(0xed0, 0x201), ...out(0xed4, 16), ...out(0xed6, 0x100), ...out(0xed8, 0x800),
    ...out(0xeda, 0), ...out(0xef8, 0x100), ...out(0xefa, 0), 0xf4]);
  for (const autoStartupKey of [true, false]) {
    const sim = new WasmIrSimulator(new WebAssembly.Instance(mod, createWasmImportObject()), ir, 'verilator');
    t.after(() => sim.destroy());
    const preset = { ...ao486CpuPreset, autoStartupKey };
    const execute = createMachine(sim, { preset, pcMedia, names: [], clocks: ['clk'], baseURL: '' });
    const { metadata } = await execute({ type: 'boot' });
    const slot = (name: string) => metadata!.names.indexOf(name);
    for (const typed of [false, true, false]) {
      if (typed) await execute({ type: 'input', bytes: Uint8Array.of(65) });
      const { snapshot } = await execute({ type: 'advance', clock: 'clk', count: 4096 });
      assert.equal(snapshot!.signals[slot('floppy_boot_file')], 3);
      assert.equal(snapshot!.signals[slot('keyboard_count')], Number(autoStartupKey || typed));
      assert.equal(snapshot!.signals[slot('startup_key_sent')], Number(autoStartupKey && !typed));
      const reset = await execute({ type: 'reset' });
      assert.equal(reset.snapshot!.signals[slot('startup_key_sent')], 0);
    }
  }
});

test('DOS boot progress follows FAT12 chains and distinguishes echoed startup commands from the prompt', () => {
  const disk = blankMedia().disk;
  assert.ok(bootSectors(disk).every(v => !v));
  disk.set([0, 2, 1, 1, 0, 2, 224, 0, 64, 11, 240, 9, 0], 11);
  const root = 19 * 512;
  disk.set(new TextEncoder().encode('COMMAND COM'), root);
  disk[root + 26] = 2;
  disk[root + 29] = 8; // four clusters, including a corrupt cycle
  disk.set([5, 0, 0, 0, 0x30, 0, 0xff], 512 + 3); // FAT[2] = 5, FAT[5] = 3
  disk[512 + 4] = 0x20; // FAT[3] = 2
  const table = bootSectors(disk);
  assert.deepEqual([33, 34, 35, 36].map(sector => bootFiles[table[sector]]), ['COMMAND.COM', 'COMMAND.COM', '', 'COMMAND.COM']);
  assert.equal(reachedPrompt('Starting MS-DOS...\nA:\\>ECHO ON\nA:\\>'), false);
  assert.equal(reachedPrompt('A:\\>PROMPT $P$G  \n\nA:\\>'), true);
});

test('AO486 requests the three packaged files and rejects a missing disk without prompting', async () => {
  const requests: string[] = [];
  await assert.rejects(fetchBootMedia(async (url: string) => {
    requests.push(url);
    return url.endsWith('.img') ? new Response(null, { status: 404 }) : new Response(new Uint8Array());
  }), /msdos622_boot.img/);
  assert.deepEqual(requests, firmware.map(f => './assets/fixtures/ao486/' + f.name));
});

test('bundles require both AO486 boards, hierarchies, BIOS files and the exact DOS floppy', t => {
  const dist = mkdtempSync(join(tmpdir(), 'ao486-dist-'));
  t.after(() => rmSync(dist, { recursive: true, force: true }));
  const verify = () => hasBundledAo486(webRoot, dist);
  assert.equal(verify(), false);
  for (const file of [ao486CpuPreset.simulators.verilator.path, ao486Preset.simulators.verilator.path, 'assets/ao486']) {
    mkdirSync(dirname(join(dist, file)), { recursive: true });
    cpSync(join(webRoot, file), join(dist, file), { recursive: true });
  }
  assert.equal(verify(), false, 'missing boot files');
  assert.throws(() => validateMedia(blankMedia()), /boot0.rom digest mismatch/);
  writeMedia(dist, blankMedia());
  assert.equal(verify(), false);
  const boot0 = join(dist, mediaPath, 'boot0.rom');
  rmSync(boot0);
  assert.equal(verify(), false, 'incomplete boot files');
});
