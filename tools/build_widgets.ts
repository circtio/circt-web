import { createHash } from 'node:crypto';
import { cp, mkdir, rename, rm } from 'node:fs/promises';
import { basename, join, resolve } from 'node:path';
import { catalog } from '../widgets/options';
import { webRoot } from './paths';

const root = join(webRoot, 'widgets');
const folder = join(webRoot, 'dist/embed/v1');
const staging = folder + '.building';
const args = Bun.argv.slice(2);
if (args.length && (args.length !== 2 || args[0] !== '--roms')) {
  throw new Error('Usage: bun run build:widgets [--roms /path/to/gameboy/roms]');
}
const roms = args[1] && resolve(args[1]);
const assets: Record<string, { path: string; sha256: string }> = {};

async function add(key: string, path = join(webRoot, key), expected?: string) {
  const bytes = await Bun.file(path).bytes();
  const sha256 = createHash('sha256').update(bytes).digest('hex');
  if (expected && expected !== sha256) throw new Error('Incorrect Game Boy media file ' + basename(path));
  const name = './data/' + sha256.slice(0, 16) + '-' + basename(path);
  await Bun.write(join(staging, name), bytes);
  assets[key] = { path: name, sha256 };
}

async function bundle(entry: string, define: Record<string,string> = {}) {
  const build = await Bun.build({
    entrypoints: [join(root, entry + '.ts')], target: 'browser', format: 'esm',
    minify: true, define, loader: { '.rb': 'text' }
  });
  if (!build.success || build.outputs.length !== 1) throw new Error(build.logs.join('\n') || 'Unexpected bundle layout');
  const output = build.outputs[0];
  const name = (entry === 'embed' || entry === 'options' || entry === 'diagrams') ? entry + '.js' : entry + '.' + output.hash + '.js';
  await Bun.write(join(staging, name), output);
  return './' + name;
}

await rm(staging, { recursive: true, force: true });
await mkdir(join(staging, 'data'), { recursive: true });
for (const name of ['adder', 'gates', 'cpu', 'counter', 'mos6502', 'riscv', 'alu', 'register', 'ram', 'hazard', 'forwarding', 'gameboy']) await add('widgets/models/' + name + '.rhdp');
await add('assets/pkg/ir_interpreter.wasm');
await add('assets/pkg/apple2_verilator.wasm');
await add('assets/pkg/ir_compiler_mos6502.wasm');
if (roms) {
  const key = 'assets/fixtures/gameboy/roms/';
  await add(key + 'dmg_boot.bin', join(roms, 'dmg_boot.bin'), '6f07f7c177f1ec528aa6f0965a4b363cf87dd9f70ac61f15acd87164009c9061');
  await add(key + 'pop.gb', join(roms, 'pop.gb'), 'f0e857de436c5d2abaf56be408b9fe9c2845652227e413e00d5995d19c6be39b');
  await add(key + 'pop.verilator.checkpoints');
}
await add('widgets/models/gameboy.json');
await add('assets/pkg/gameboy_verilator.wasm');

const worker = await bundle('worker', { WIDGET_ASSETS: JSON.stringify(assets) });
// This checkout owns the teaching circuits. Resolve its revision at bundle
// time so committing generated probe metadata never changes its own hash.
const git = Bun.spawnSync(['git', 'rev-parse', '--show-toplevel', 'HEAD'], { cwd: webRoot });
const [directory, revision] = git.stdout.toString().trim().split('\n');
const sourceRef = directory === webRoot && /^[a-f0-9]{40}$/.test(revision) ? revision : 'main';
const ui = await bundle('widget', {
  WIDGET_WORKER_URL: JSON.stringify(worker), HAS_GAMEBOY: String(!!roms), WEB_SOURCE_REF: JSON.stringify(sourceRef)
});
await bundle('embed');
await bundle('options');
await bundle('diagrams');
await Bun.write(join(staging, 'catalog.json'), JSON.stringify(catalog, null, 2) + '\n');
await cp(join(root, 'fonts'), join(staging, 'fonts'), { recursive: true });
const css = await Promise.all(['widget.css', 'inspection.css', 'schematic.css', 'cutaway.css', 'cpu/style.css', 'gameboy/style.css', 'apple2/style.css', 'mos6502/style.css', 'riscv/style.css', 'books/style.css'].map(name => Bun.file(join(root, name)).text()));
await Bun.write(join(staging, 'widget.css'), css.join('\n'));
const html = await Bun.file(join(root, 'index.html')).text();
await Bun.write(join(staging, 'index.html'), html.replace('./widget.js', ui));
await rm(folder, { recursive: true, force: true });
await rename(staging, folder);
console.log('Built dist/embed/v1' + (roms ? ' with Game Boy media' : ''));
