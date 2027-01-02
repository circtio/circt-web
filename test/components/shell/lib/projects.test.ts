import test from 'node:test';
import assert from 'node:assert/strict';
import { RUNNER_SELECT_OPTIONS } from '../../../../app/components/runner/config/presets';
import { projects, recentProjects, searchProjects } from '../../../../app/components/shell/lib/projects';

test('the project picker exposes every installed preset, resolving exact IDs before variants', () => {
  assert.deepEqual(projects.map(p => p.id).sort(), RUNNER_SELECT_OPTIONS.map(p => p.value).sort());
  for (const p of projects) assert.equal(searchProjects(p.id)[0]?.id, p.id, p.id);
  assert.deepEqual(searchProjects('   '), projects);
  assert.deepEqual(searchProjects('not a real machine'), []);
  assert.deepEqual(searchProjects('***'), []);
});

test('search includes years, processors, aliases and demo names', () => {
  const expected = [
    ['ap', 'apollo'], ['1969', 'apollo'], ['agc', 'apollo'], ['orbit harvest', 'atari2600'],
    ['6507', 'atari2600'], ['PDP-1', 'pdp1'], ['PDP 11', 'pdp11'], ['intel 4004', 'i4004'],
    ['MNIST', 'nvdla'], ['IBM', 'a2o'], ['a20', 'a2o'], ['RISC V', 'riscv'], ['ao486 cpu', 'ao486_cpu'],
    ['T1', 'sparc_t1'], ['68000', 'amiga'], ['sony', 'psx'], ['super nes', 'snes'],
    ['Mandelbrot', 'cpu'], ['custom', 'generic'], ['gameboy', 'gameboy']
  ];
  for (const [query, id] of expected) assert.equal(searchProjects(query)[0]?.id, id, query);
  assert.deepEqual(searchProjects('ap').slice(0, 2).map(p => p.id), ['apollo', 'apple2']);
  assert.match(searchProjects('apollo')[0].detail, /Luminary 099.*1969/);
});

test('recents keep the committed design first and reject duplicates and stale entries', () => {
  assert.deepEqual(recentProjects('cpu', ['apple2','removed','cpu','gameboy','apollo']),
    ['cpu', 'apple2', 'gameboy']);
  assert.deepEqual(recentProjects('apple2', ['apple2','__proto__','apple2']), ['apple2']);
  assert.deepEqual(recentProjects('gameboy', null), ['gameboy']);
});
