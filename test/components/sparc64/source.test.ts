import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join, posix } from 'node:path';
import test from 'node:test';
import { verifyDigest } from '../../../app/components/sim/runtime/execution_plan';
import { webRoot } from '../../../tools/paths';

test('the GPL archive contains the editable SPARC64 tree and its exact compilation inputs', async () => {
  const load = (path: string) => readFileSync(join(webRoot, 'assets/sparc64', path));
  const files = await new Bun.Archive(load('source.tar.gz')).files();
  for (const name of files.keys()) assert.doesNotMatch(name, /\.(?:img|gb|rom|bin|iso)$/i, name);
  const read = async (path: string) => {
    const file = files.get('sparc64/' + path);
    assert.ok(file, path);
    return Buffer.from(await file.arrayBuffer());
  };
  for (const name of ['NOTICE', 'COPYING', 'provenance.json']) {
    assert.deepEqual(await read(name), load(name));
  }
  const source = JSON.parse(load('provenance.json').toString());
  assert.deepEqual([source.top, source.frontend, source.lowering], ['s1_top', 'ruby', 'firrtl']);
  assert.equal(source.construction, 'circt.construction.v2');
  assert.ok(source.modules > 1);
  verifyDigest(await read('rtl/s1_top.sv'), source.verilog, 'SPARC64 generated SystemVerilog');
  for (const [name, sha] of Object.entries<string>(source.abi.generated)) {
    verifyDigest(await read(name), sha, 'SPARC64 ' + name);
  }
  for (const [name, sha] of Object.entries<string>(source.abi.web)) {
    verifyDigest(await read(posix.join('tools/sparc64', name)), sha, 'SPARC64 build input ' + name);
  }
  verifyDigest(load('ports.json'), source.abi.ports, 'SPARC64 generated pins');
  const hashes: Record<string, string> = {};
  const names = [...files.keys()].filter(path => path.startsWith('sparc64/raised/') && path.endsWith('.rb'))
    .map(path => path.slice('sparc64/raised/'.length)).sort();
  const report = JSON.parse((await read('raised/import_report.json')).toString());
  assert.deepEqual(names, report.raised_files);
  assert.deepEqual(await read('raised/source_manifest.json'), await read('inputs/source_manifest.json'));
  const manifest = JSON.parse((await read('inputs/source_manifest.json')).toString());
  assert.deepEqual(report.provenance, manifest);
  // Only the archive adds this reversible prefix. Check each stage hash
  // against the exact bytes that were parsed, including the first line.
  const notice = Buffer.from('/* Modified by the CIRCT workspace on 2026-12-30. See stage.patch. */ ');
  const stageInput = async (name: string) => {
    const file = await read('inputs/' + name);
    const { source_sha256, staged_sha256 } = manifest.files[name];
    const changed = source_sha256 !== staged_sha256;
    assert.equal(file.subarray(0, notice.length).equals(notice), changed, name);
    const input = changed ? file.subarray(notice.length) : file;
    verifyDigest(input, staged_sha256, name);
    return input;
  };
  const delay = manifest.cycle_delays?.find(({ file }: { file: string }) => file.endsWith('/cluster_header.v'));
  assert.ok(delay, 'the removed clock delay must be documented');
  const staged = await stageInput(delay.file);
  verifyDigest(staged, delay.staged_sha256, delay.file);
  assert.equal(staged.toString().split('\n')[delay.line - 1].trim(), delay.after);
  assert.match(delay.before, /assign #10 rclk = gclk/);
  verifyDigest(await read('inputs/s1_top.sv'), manifest.translation_sha256, 'SPARC64 translation unit');
  for (const name of Object.keys(manifest.files)) await stageInput(name);
  for (const name of Object.keys(manifest.models)) {
    verifyDigest(await read('inputs/models/' + name + '.v'), manifest.models[name], name);
  }
  for (const name of [...names, 'import_report.json', 'source_manifest.json']) {
    const data = await read('raised/' + name);
    if (name.endsWith('.rb')) {
      assert.match(data.toString().split('\n', 2)[1], /^# Modified 2026-12-30 by circtio\./, name);
    }
    hashes[name] = createHash('sha256').update(data).digest('hex');
  }
  verifyDigest(Buffer.from(JSON.stringify(hashes)), source.ruby, 'SPARC64 Ruby');
  assert.match((await read('files.f')).toString(), /^rtl\/s1_top\.sv$/m);
  assert.doesNotMatch((await read('files.f')).toString(), /inputs\/|\.v$/m);
  for (const name of ['inputs/s1_top.sv', 'inputs/source_manifest.json', 'inputs/os2wb/s1_top.v',
    'stage.patch', 'std_abi_wrapper_s1_top.cpp', 'adapter.cpp', 'BUILD.txt', 'rebuild.sh', 'LICENSE.workspace']) {
    assert.ok((await read(name)).byteLength, name);
  }
});
