import assert from 'node:assert/strict';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { bootFiles, bootSectors, reachedPrompt } from '../../../app/components/ao486/boot_progress';
import { fetchBootMedia, firmware, mediaPath, validateMedia } from '../../../app/components/ao486/media';
import { ao486Preset } from '../../../app/components/ao486/preset';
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

const { simIrPath, simulators: { verilator } } = ao486Preset;

test('the AO486 build identifies its raised CPU, diagram and public trace pins', () => {
  const provenance = readFileSync(join(webRoot, 'assets/ao486/provenance.json'));
  verifyDigest(provenance, verilator.provenance, 'AO486 provenance');
  const source = JSON.parse(provenance.toString());
  assert.deepEqual([source.top, source.frontend, source.lowering], ['ao486', 'ruby', 'firrtl']);
  assert.ok(source.modules > 1);
  for (const key of ['ruby', 'firrtl', 'mlir', 'verilog']) assert.match(source[key], /^[0-9a-f]{64}$/);
  verifyDigest(readFileSync(join(webRoot, ao486Preset.explorerIrPath)), verilator.hierarchy, 'AO486 hierarchy');
  const { ports } = JSON.parse(readFileSync(join(webRoot, simIrPath), 'utf8'));
  for (const name of ['trace_rd_eip', 'trace_exe_eip', 'trace_exc_eip', 'trace_exc_vector']) {
    assert.ok(ports.some((pin: { name: string }) => pin.name === name), name);
  }
});

test('the checked-in CPU executes a tiny real-mode program through the worker bus without external media', async t => {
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
  const execute = createMachine(sim, { preset: ao486Preset, pcMedia, names: [], clocks: ['clk'], baseURL: '' });
  const { metadata } = await execute({ type: 'boot' });
  assert.equal(metadata?.runner, 'ao486');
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

test('bundles require the AO486 CPU, hierarchy, both BIOS files and the exact DOS floppy', t => {
  const dist = mkdtempSync(join(tmpdir(), 'ao486-dist-'));
  t.after(() => rmSync(dist, { recursive: true, force: true }));
  const verify = () => hasBundledAo486(webRoot, dist);
  assert.equal(verify(), false);
  for (const file of [verilator.path, simIrPath, ao486Preset.explorerIrPath, 'assets/ao486/LICENSE', 'assets/ao486/provenance.json']) {
    mkdirSync(dirname(join(dist, file)), { recursive: true });
    cpSync(join(webRoot, file), join(dist, file));
  }
  assert.equal(verify(), false, 'missing boot files');
  assert.throws(() => validateMedia(blankMedia()), /boot0.rom digest mismatch/);
  writeMedia(dist, blankMedia());
  assert.equal(verify(), false);
  const boot0 = join(dist, mediaPath, 'boot0.rom');
  rmSync(boot0);
  assert.equal(verify(), false, 'incomplete boot files');
});
