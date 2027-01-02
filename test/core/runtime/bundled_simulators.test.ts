import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { hasLocalSourcePath, hasBundledProcessor, hasBundledVerilator, hasBundledPipeline, hasBundledSparc64, hasBundledEntry, hasBundledSimulators, hasBundledCheckpoints, hasBundledDefaults, hasBundledPlan, mediaFallbacks, missingProjects, pruneObsoleteAssets } from '../../../tools/bundled_simulators';
import { processorModels } from '../../../app/components/processors/bindings';
import { webRoot } from '../../../tools/paths';
import { pipelinePreset } from '../../../app/components/rv32_pipeline/preset';
import { sparcPreset } from '../../../app/components/sparc64/preset';
import { packCheckpoints } from '../../../app/components/gameboy/lib/checkpoints';
import { GENERATED_RUNNER_PRESETS } from '../../../app/components/runner/config/generated_presets';

test('checked-in runner presets match the published WebAssembly binaries', () => {
  const base = join(webRoot, 'app/components/runner/config/generated_presets');
  assert.deepEqual(readFileSync(base + '.ts'), readFileSync(base + '.mjs'));
  const { outputs } = JSON.parse(readFileSync(join(webRoot, 'assets/pkg/.web_build_stamp'), 'utf8'));
  for (const [name, expected] of Object.entries(outputs)) {
    const bytes = readFileSync(join(webRoot, 'assets/pkg', name));
    assert.equal(hasLocalSourcePath(bytes), false, name + ' contains a local source path');
    assert.equal(createHash('sha256').update(bytes).digest('hex'), expected, name);
  }
  for (const preset of Object.values(GENERATED_RUNNER_PRESETS)) {
    for (const binding of Object.values(preset.simulators)) {
      const name = basename(binding.path);
      assert.equal(binding.path, './assets/pkg/' + name);
      assert.equal(binding.sha256, outputs[name], preset.id + ' uses a stale hash for ' + name);
    }
  }
});

test('the project catalog requires both IR files and ignores stale builds', t => {
  const web = mkdtempSync(join(tmpdir(), 'circt-projects-'));
  t.after(() => rmSync(web, { recursive: true, force: true }));
  const { apple2 } = GENERATED_RUNNER_PRESETS;
  const add = (name: string, text = '{}') => {
    mkdirSync(dirname(join(web, name)), { recursive: true });
    writeFileSync(join(web, name), text);
  };
  add(join('dist', apple2.simIrPath));
  add(join('dist', apple2.explorerIrPath));
  assert.deepEqual(missingProjects(web), Object.keys(GENERATED_RUNNER_PRESETS));
  add(apple2.simIrPath);
  add(apple2.explorerIrPath, '');
  assert.ok(missingProjects(web).includes('apple2'));
  add(apple2.explorerIrPath);
  assert.deepEqual(missingProjects(web), Object.keys(GENERATED_RUNNER_PRESETS).filter(id => id !== 'apple2'));
});

test('only boards missing their own startup files select a media-free example', t => {
  const web = mkdtempSync(join(tmpdir(), 'circt-examples-'));
  t.after(() => rmSync(web, { recursive: true, force: true }));
  const { apple2, mos6502, gameboy } = GENERATED_RUNNER_PRESETS;
  function add(path: string, content = 'example') {
    mkdirSync(dirname(join(web, path)), { recursive: true });
    writeFileSync(join(web, path), content);
  }
  add(join('dist', mos6502.defaultBin.path));
  assert.deepEqual(mediaFallbacks(web), ['mos6502', 'apple2', 'gameboy']);
  add(mos6502.defaultBin.path);
  add(apple2.defaultBin.path);
  add(gameboy.defaultBin.path);
  assert.deepEqual(mediaFallbacks(web), ['apple2', 'gameboy']);
  add(apple2.romPath);
  add(gameboy.io.rom.path, '');
  assert.deepEqual(mediaFallbacks(web), ['gameboy']);
  add(gameboy.io.rom.path);
  assert.deepEqual(mediaFallbacks(web), []);
  unlinkSync(join(web, gameboy.defaultBin.path));
  unlinkSync(join(web, apple2.defaultBin.path));
  assert.deepEqual(mediaFallbacks(web), ['apple2', 'gameboy']);
});

test('the desktop and browser reject a stale runtime in the distribution', t => {
  const dist = mkdtempSync(join(tmpdir(), 'circt-retired-runtime-'));
  t.after(() => rmSync(dist, { recursive: true, force: true }));
  mkdirSync(join(dist, 'assets/pkg'), { recursive: true });
  writeFileSync(join(dist, 'index.html'), '<script type="module" src="./main.current.js"></script>');
  writeFileSync(join(dist, 'main.current.js'), 'current');
  assert.ok(hasBundledEntry(dist));
  for (const name of ['mruby.js', 'mruby.wasm', 'mirb.js', 'mirb.wasm', 'mirb_worker.js', 'mruby.version.json']) {
    const path = join(dist, 'assets/pkg', name);
    writeFileSync(path, 'stale');
    assert.equal(hasBundledEntry(dist), false, name);
    unlinkSync(path);
  }
});

test('incremental builds remove obsolete source and dist artifacts without touching workers or embeds', t => {
  const web = mkdtempSync(join(tmpdir(), 'circt-cleanup-'));
  const dist = join(web, 'dist');
  t.after(() => rmSync(web, { recursive: true, force: true }));
  const retired = ['mruby.js', 'mruby.wasm', 'mirb.js', 'mirb.wasm', 'mirb_worker.js', 'mruby.version.json'];
  for (const root of [web, dist]) {
    mkdirSync(join(root, 'assets/pkg'), { recursive: true });
    for (const file of retired) writeFileSync(join(root, 'assets/pkg', file), 'retired');
    writeFileSync(join(root, 'assets/pkg/simulation_worker.js'), 'active');
  }
  mkdirSync(join(dist, 'embed'));
  const keep = ['main.current.js', 'main.current.js.map', 'embed/main.other.js', 'coi-serviceworker.js'];
  for (const file of keep) writeFileSync(join(dist, file), 'keep');
  for (const file of ['main.previous.js', 'main.previous.js.map']) writeFileSync(join(dist, file), 'old');
  pruneObsoleteAssets(web, dist, 'main.current.js');
  pruneObsoleteAssets(web, dist, 'main.current.js');
  for (const root of [web, dist]) {
    for (const file of retired) assert.equal(existsSync(join(root, 'assets/pkg', file)), false, file);
    assert.equal(readFileSync(join(root, 'assets/pkg/simulation_worker.js'), 'utf8'), 'active');
  }
  for (const file of keep) assert.equal(readFileSync(join(dist, file), 'utf8'), 'keep');
  assert.equal(existsSync(join(dist, 'main.previous.js')), false);
  assert.equal(existsSync(join(dist, 'main.previous.js.map')), false);
});

test('desktop requires a single current browser entry without old bundles', t => {
  const dist = mkdtempSync(join(tmpdir(), 'rhdl-entry-'));
  t.after(() => rmSync(dist, { recursive: true, force: true }));
  const entry = '<script type="module" src="./main.current.js"></script>';
  writeFileSync(join(dist, 'main.old.js'), 'old');
  writeFileSync(join(dist, 'index.html'), entry);
  assert.equal(hasBundledEntry(dist), false);
  writeFileSync(join(dist, 'main.current.js'), '');
  assert.equal(hasBundledEntry(dist), false);
  writeFileSync(join(dist, 'main.current.js'), 'current');
  assert.equal(hasBundledEntry(dist), false);
  unlinkSync(join(dist, 'main.old.js'));
  assert.ok(hasBundledEntry(dist));
  writeFileSync(join(dist, 'index.html'), entry + entry);
  assert.equal(hasBundledEntry(dist), false);
});

test('desktop prebuild requires every stamped binary and both simulation and rendering workers', t => {
  const pkg = mkdtempSync(join(tmpdir(), 'rhdl-simulators-'));
  t.after(() => rmSync(pkg, { recursive: true, force: true }));
  const hash = createHash('sha256').update('current').digest('hex');
  const outputs = { 'ir_interpreter.wasm': hash, 'riscv_verilator.wasm': hash };
  const names = [...Object.keys(outputs), 'simulation_worker.js', 'gameboy_worker.js',
    'schematic_render_worker.js', 'elk-worker.min.js'];
  for (const name of names) writeFileSync(join(pkg, name), 'current');
  assert.ok(hasBundledSimulators(pkg, outputs));
  assert.equal(hasBundledSimulators(pkg, {}), false);
  for (const name of names) {
    unlinkSync(join(pkg, name));
    assert.equal(hasBundledSimulators(pkg, outputs), false, name);
    writeFileSync(join(pkg, name), '');
    assert.equal(hasBundledSimulators(pkg, outputs), false, name);
    writeFileSync(join(pkg, name), 'current');
  }
  const leaked = '/tmp/linked checkout/target/out/aot_generated.rs';
  const digest = createHash('sha256').update(leaked).digest('hex');
  writeFileSync(join(pkg, 'ir_interpreter.wasm'), leaked);
  assert.equal(hasBundledSimulators(pkg, { ...outputs, 'ir_interpreter.wasm': digest }), false);
  writeFileSync(join(pkg, 'ir_interpreter.wasm'), 'current');
  writeFileSync(join(pkg, 'riscv_verilator.wasm'), 'stale');
  assert.equal(hasBundledSimulators(pkg, outputs), false);
});
test('desktop requires startup software and detects missing or stale copies of optional files', t => {
  const web = mkdtempSync(join(tmpdir(), 'rhdl-startup-'));
  const dist = join(web, 'dist');
  mkdirSync(dist);
  t.after(() => rmSync(web, { recursive: true, force: true }));
  const apple = { id: 'apple2', romPath: './boot', defaultBin: { path: './program' } };
  const riscv = {
    id: 'riscv', defaultBin: { path: './kernel' }, defaultDisk: { path: './disk' },
    defaultSrcmap: { path: './srcmap' }, defaultAssets: [{ path: './initramfs' }]
  };
  assert.equal(hasBundledDefaults(web, dist, apple), false);
  assert.ok(hasBundledDefaults(web, dist, riscv));

  for (const dir of [web, dist]) {
    for (const name of ['boot', 'program', 'kernel', 'disk', 'srcmap', 'initramfs']) {
      writeFileSync(join(dir, name), 'current');
    }
  }
  for (const preset of [apple, riscv]) {
    const names = preset === apple ? ['boot', 'program'] : ['kernel', 'disk', 'srcmap', 'initramfs'];
    for (const name of names) {
      assert.ok(hasBundledDefaults(web, dist, preset));
      const file = join(dist, name);
      unlinkSync(file);
      assert.equal(hasBundledDefaults(web, dist, preset), false, name);
      writeFileSync(file, 'changed');
      assert.equal(hasBundledDefaults(web, dist, preset), false, name);
      writeFileSync(file, 'current');
    }
  }
  unlinkSync(join(web, 'kernel'));
  assert.equal(hasBundledDefaults(web, dist, riscv), false);
});

test('desktop checks the exact plan and bindings for each preset sharing a model', t => {
  const dist = mkdtempSync(join(tmpdir(), 'rhdl-plans-'));
  t.after(() => rmSync(dist, { recursive: true, force: true }));
  const header = Buffer.alloc(44);
  header.write('RHDP');
  header.writeUInt32LE(1, 4);
  const plan = Buffer.concat([header, createHash('sha256').update(header).digest()]);
  const digest = createHash('sha256').update(plan).digest('hex');
  const inputs = { 'design/riscv': digest, 'construction/riscv': 'circt.construction.v2' };
  const outputs = { 'cpu.wasm': 'binary-hash' };
  const binding = { path: './assets/pkg/cpu.wasm', model_id: header.subarray(12).toString('hex'), sha256: 'binary-hash' };
  const model = {
    frontend: 'ruby', construction: 'circt.construction.v2', lowering: 'firrtl',
    model_id: binding.model_id, abi: 1, target: 'wasm32-unknown-unknown', profile: 'hw-comb-seq-1', sha256: digest
  };
  const check = (id: string) => hasBundledPlan(dist, {
    simIrPath: `./${id}.json`, simulators: { compiler: binding }
  }, inputs, outputs);

  for (const id of ['riscv', 'riscv_linux']) {
    writeFileSync(join(dist, `${id}.rhdp`), plan);
    writeFileSync(join(dist, `${id}.json`), JSON.stringify({ rhdl_model: { ...model, path: `./${id}.rhdp` } }));
    assert.ok(check(id));
  }
  inputs['construction/riscv'] = 'circt.construction.v1';
  assert.equal(check('riscv_linux'), false);
  inputs['construction/riscv'] = 'circt.construction.v2';
  writeFileSync(join(dist, 'riscv_linux.json'), JSON.stringify({
    rhdl_model: { ...model, path: './riscv_linux.rhdp', construction: 'circt.construction.v1' }
  }));
  assert.equal(check('riscv_linux'), false);
  writeFileSync(join(dist, 'riscv_linux.json'), JSON.stringify({
    rhdl_model: { ...model, path: './riscv_linux.rhdp', model_id: 'old' }
  }));
  assert.equal(check('riscv_linux'), false);
  assert.ok(check('riscv'));
  outputs['cpu.wasm'] = 'changed';
  assert.equal(check('riscv'), false);
  outputs['cpu.wasm'] = 'binary-hash';
  writeFileSync(join(dist, 'riscv.rhdp'), 'swapped');
  assert.equal(check('riscv'), false);
});

test('desktop rejects a swapped checkpoint or a changed boot ROM even if the plans match', t => {
  const web = mkdtempSync(join(tmpdir(), 'rhdl-checkpoints-'));
  const dist = join(web, 'dist');
  t.after(() => rmSync(web, { recursive: true, force: true }));
  const roms = 'assets/fixtures/gameboy/roms';
  const state = (n: number) => Uint8Array.of(n);
  const boot = state(8);
  const cart = state(9);
  const names = ['pop.checkpoints', 'pop.arcilator.checkpoints', 'pop.verilator.checkpoints'];
  const bundles = names.map((_, i) => packCheckpoints('core', boot, cart, {
    title: state(0), menu: state(i), level1: state(2)
  }));
  for (const dir of [web, dist]) {
    mkdirSync(join(dir, roms), { recursive: true });
    writeFileSync(join(dir, roms, 'dmg_boot.bin'), boot);
    writeFileSync(join(dir, roms, 'pop.gb'), cart);
    names.forEach((name, i) => writeFileSync(join(dir, roms, name), bundles[i]));
  }
  writeFileSync(join(dist, 'board.json'), 'core');
  const valid = () => hasBundledCheckpoints(web, dist, 'board.json');
  assert.ok(valid());
  for (const [name, bytes] of [['dmg_boot.bin', boot], ['pop.gb', cart]] as const) {
    writeFileSync(join(web, roms, name), state(1));
    assert.equal(valid(), false, name);
    writeFileSync(join(web, roms, name), bytes);
    assert.ok(valid());
  }
  writeFileSync(join(dist, roms, names[1]), bundles[0]);
  assert.equal(valid(), false);
  writeFileSync(join(dist, roms, names[1]), bundles[1]);
  assert.ok(valid());
  writeFileSync(join(dist, roms, 'dmg_boot.bin'), state(1));
  assert.equal(valid(), false);
});

test('the W1 bundle requires the matching GPL source and the RV32 pipeline requires its own model and guest', t => {
  const dist = mkdtempSync(join(tmpdir(), 'circt-models-'));
  t.after(() => rmSync(dist, { recursive: true, force: true }));
  function copy(file: string) {
    mkdirSync(dirname(join(dist, file)), { recursive: true });
    cpSync(join(webRoot, file), join(dist, file), { recursive: true });
  }
  const w1 = () => hasBundledSparc64(webRoot, dist);
  const pipeline = () => hasBundledPipeline(webRoot, dist);
  for (const file of ['assets/sparc64', 'assets/rv32_pipeline', sparcPreset.simulators.verilator.path,
    pipelinePreset.simulators.interpreter.path, pipelinePreset.simulators.verilator.path]) copy(file);
  assert.equal(w1(), true);
  assert.equal(pipeline(), true);
  copy('tools/sparc64');
  copy('tools/verilator.version');
  assert.equal(hasBundledSparc64(dist, dist), true);
  for (const file of ['tools/sparc64/adapter.cpp', 'tools/sparc64/rebuild.sh', 'tools/sparc64/build.rb',
    'tools/verilator.version']) {
    writeFileSync(join(dist, file), 'stale');
    assert.equal(hasBundledSparc64(dist, dist), false, file);
    copy(file);
  }
  for (const file of ['assets/sparc64/COPYING', 'assets/sparc64/source.tar.gz', sparcPreset.simIrPath]) {
    writeFileSync(join(dist, file), 'stale');
    assert.equal(w1(), false, file);
    copy(file);
  }
  for (const file of ['assets/sparc64/provenance.json', sparcPreset.explorerIrPath]) {
    writeFileSync(join(dist, file), '{}');
    // Identical stale source and packaged files must not satisfy the model stamp.
    assert.equal(hasBundledSparc64(dist, dist), false, file);
    copy(file);
  }
  for (const file of ['assets/rv32_pipeline/model.rhdp', pipelinePreset.schematicPath,
    pipelinePreset.sourceBundlePath, pipelinePreset.defaultBin.path, pipelinePreset.simulators.verilator.path]) {
    writeFileSync(join(dist, file), 'stale');
    assert.equal(pipeline(), false, file);
    copy(file);
  }
});


for (const [id, asset] of [
  ['snes', 'demo.bin'], ['psx', 'preview.png'], ['i4004', 'fibonacci.py.txt'], ['apollo', 'NOTICE']
] as const) {
  test(id + ' requires the matching ' + asset, t => {
    const dist = mkdtempSync(join(tmpdir(), 'circt-processors-'));
    t.after(() => rmSync(dist, { recursive: true, force: true }));
    mkdirSync(join(dist, 'assets/pkg'), { recursive: true });
    const folder = join('assets/processors', id);
    cpSync(join(webRoot, folder), join(dist, folder), { recursive: true });
    const { path } = processorModels[id];
    cpSync(join(webRoot, path), join(dist, path));
    assert.ok(hasBundledProcessor(webRoot, dist, id));
    writeFileSync(join(dist, folder, asset), 'stale');
    assert.equal(hasBundledProcessor(webRoot, dist, id), false);
  });
}

test('all Verilator machines must use the release pinned by the SDK and the web build', t => {
  const web = mkdtempSync(join(tmpdir(), 'circt-verilator-'));
  const pkg = join(web, 'dist/assets/pkg');
  t.after(() => rmSync(web, { recursive: true, force: true }));
  mkdirSync(join(web, 'tools'));
  mkdirSync(pkg, { recursive: true });
  writeFileSync(join(web, 'tools/verilator.version'), '5.048\n');
  const stamp = '5.048 2026-04-26\0';
  const inputs = { verilator: '5.048' };
  const files = ['cpu_verilator', 'mos6502_verilator', 'riscv_pipeline_verilator',
    'apple2_verilator', 'gameboy_verilator', 'riscv_verilator',
    'ao486_verilator', 'ao486_system', 'sparc64_verilator',
    ...Object.values(processorModels).map(model => basename(model.path, '.wasm'))];
  for (const file of files) writeFileSync(join(pkg, file + '.wasm'), stamp);
  assert.ok(hasBundledVerilator(web, pkg, inputs));
  assert.equal(hasBundledVerilator(web, pkg, {}), false);
  assert.equal(hasBundledVerilator(web, pkg, { verilator: '5.032' }), false);
  for (const file of files) {
    const path = join(pkg, file + '.wasm');
    writeFileSync(path, '5.032 2025-01-01\0');
    assert.equal(hasBundledVerilator(web, pkg, inputs), false, file);
    writeFileSync(path, stamp);
  }
  unlinkSync(join(pkg, 'ao486_system.wasm'));
  assert.equal(hasBundledVerilator(web, pkg, inputs), false);
});
