import { RUNNER_SELECT_OPTIONS } from '../../runner/config/presets';
import { boards, demos } from '../../overview/lib/catalog';
import { instruments } from '../../processors/instruments';
import { isHistorical } from '../../processors/history';

// Labels stay aligned with the runner catalog. Keep long manufacturer names
// and variants searchable even when the sidebar uses a shorter title.
const abbreviated: Record<string, string> = {
  cpu: 'CPU8', apollo: 'Apollo AGC', altair8800: 'Altair 8800',
  amiga: 'Amiga', psx: 'PlayStation', sparc64: 'SPARC64'
};
const aliases: Record<string, string> = {
  generic: 'manual IR HDL', apple2: 'apple 2 MOS 6502 1977', gameboy: 'gb Nintendo DMG SM83 LR35902 1989',
  atari2600: 'VCS MOS 6507 6502', apollo: 'NASA lunar mission', pdp1: 'DEC PDP 1', pdp11: 'DEC PDP 11',
  snes: 'super nes super famicom', psx: 'PS1 Sony', amiga: 'motorola 68000',
  ym2151: 'fm opm audio', hp35: 'Hewlett Packard calculator', altair8800: 'Intel 8080',
  i4004: 'MCS 4', sparc_t1: 'Sun chip8', sparc_t2: 'Sun', a2o: 'IBM A20 OpenPOWER',
  boom: 'RISC V RV64', nvdla: 'NVIDIA CNN AI accelerator', ao486: 'x86', ao486_cpu: 'x86'
};
const subtitles: Record<string, string> = {
  cpu: '8-bit processor', apple2: 'MOS 6502 · 1977', gameboy: 'Nintendo DMG · 1989',
  mos6502: '8-bit processor', generic: 'Custom hardware'
};

function normalize(text: string) {
  return text.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]/g, '');
}

export const projects = RUNNER_SELECT_OPTIONS.map(({value: id, label}) => {
  const board = Object.hasOwn(boards, id) ? boards[id as keyof typeof boards] : undefined;
  const name = abbreviated[id] ?? board?.name ?? label;
  const detail = isHistorical(id) ? instruments[id].board.screen + ' · ' + instruments[id].year
    : subtitles[id] ?? board?.screen ?? '';
  const tags = [aliases[id] ?? '', ...demos.filter(d => d.runner === id).flatMap(d => [d.id, d.title])];
  return { id, label, name, detail, keywords: tags.map(normalize) };
}).sort((a,b) => a.name.localeCompare(b.name, 'en', { numeric: true }));

export type Project = (typeof projects)[number];

export function searchProjects(value: string) {
  if (!value.trim()) return projects;
  const q = normalize(value);
  if (!q) return [];
  function rank(project: Project) {
    const name = normalize(project.name);
    const id = normalize(project.id);
    if (id === q || name === q) return 0;
    if (name.startsWith(q)) return 1;
    if (name.includes(q)) return 2;
    if (id.includes(q) || normalize(project.label).includes(q)) return 3;
    if (project.detail.split(' · ').some(part => normalize(part).includes(q))) return 4;
    if (project.keywords.some(k => k.includes(q))) return 5;
    return Infinity;
  }
  return projects.map(project => ({project, rank: rank(project)}))
    .filter(result => Number.isFinite(result.rank))
    .sort((a, b) => a.rank - b.rank)
    .map(result => result.project);
}

export function recentProjects(current: string, previous: unknown): string[] {
  const ids = [current, ...Array.isArray(previous) ? previous : []];
  return [...new Set(ids)].filter(id => projects.some(p => p.id === id)).slice(0, 3);
}
