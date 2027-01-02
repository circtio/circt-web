// SPDX-License-Identifier: MIT
import { historicalExperiments, historicalPanels } from '../processors/historical_models';
import { historicalHz } from '../processors/historical_timing';
import { historicIds, type Historical } from '../processors/history';
import { instruments } from '../processors/instruments';

const gaming = new Set<Historical>(['atari2600', 'amiga', 'psx', 'snes']);
export const archiveGroups = [
  { title: 'Gaming systems', ids: historicIds.filter(id => gaming.has(id)) },
  { title: 'Computers & chips', ids: historicIds.filter(id => !gaming.has(id)) }
];

const shortNames: Partial<Record<Historical, string>> = {
  apollo: 'Apollo AGC', amiga: 'Amiga', psx: 'PlayStation', altair8800: 'Altair 8800'
};
export const archiveName = (id: Historical) => shortNames[id] ?? historicalExperiments[id].label;

export const instructions: Record<Historical, string> = {
  atari2600: 'Focus the screen and steer with the arrow keys. Press Z or Space to fire.',
  amiga: 'Focus the screen and use the left and right arrows to steer the boat.',
  psx: 'Focus the screen and use the arrow keys. Z toggles rotation and Enter resets the view.',
  snes: 'Focus the screen and steer with the arrow keys. Z or Space holds B. Enter restarts.',
  apollo: 'Pause the clock and compare the latest pulse edges with the memory addresses.',
  cray1: 'Compare the input lanes with the doubled results. Select Sum to check the expected total.',
  pdp1: 'Focus the display and hold ←, → or Z to change the trace.',
  i4004: 'Look for the carry when a sum grows larger than one four-bit digit.',
  ym2151: 'After the run, play the captured samples and compare the two channels.',
  pdp11: 'Each new line is one generation of Rule 90. Select DL11 bytes to inspect the output.',
  hp35: 'Focus the keypad to type. Press R to take a square root.',
  altair8800: 'Panel Stop halts only the 8080. Pause stops all clocks.'
};

export function archiveSignals(id: Historical, local: boolean) {
  const signals = instruments[id].instruments;
  // The demo reads arbitrary RAM locations as game coordinates. For other
  // programs show pins with a hardware meaning independent of those bytes.
  if (local && id === 'atari2600') return Object.values({ ...signals, input: {
    label: 'Bank', pin: 'bank', bits: historicalPanels.atari2600.widths.bank,
    note: 'The cartridge mapper selects the current 4 KiB bank. The first bank is zero.'
  } });
  if (local && id === 'amiga') return Object.values({ ...signals, input: {
    label: 'Beam X', pin: 'beam_x', bits: historicalPanels.amiga.widths.beam_x,
    note: 'The horizontal counter follows the beam across each scanline.'
  } });
  return Object.values(signals);
}

const digits = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 });
export function formatSignal(n: number | undefined, hex = false): string {
  if (n === undefined || !Number.isFinite(n)) return '—';
  return hex ? '$' + n.toString(16).toUpperCase() : digits.format(n);
}

// Only boards with calibrated Normal pacing have an original-speed ratio.
// Convert the FPGA's tick rate into the unit of the corresponding device.
const units: Partial<Record<Historical, [string, number, string]>> = {
  atari2600: ['6507', 315e6 / 88 / 3, 'Hz'],
  apollo: ['Crystal', 2_048_000, 'Hz'],
  pdp1: ['Core memory', 200_000, 'slots/s'],
  i4004: ['4004', 750_000, 'Hz'],
  ym2151: ['YM2151', 3_579_545, 'Hz'],
  hp35: ['HP-35 script', 3_500, 'µops/s'],
  altair8800: ['Replica board', 27_000_000, 'Hz']
};

export function archiveRate(id: Historical, hz: number, fps?: number) {
  const board = historicalHz(id), unit = units[id];
  // Prism swaps VRAM pages via GP1 independently of vertical sync.
  const suffixVideo = id === 'psx' ? 'updates/s' : 'FPS';
  const frames = fps && fps > 0 && Number.isFinite(fps)
    ? (fps < 0.01 ? '<0.01' : fps.toFixed(fps < 1 ? 2 : 1)) + ' ' + suffixVideo : '';
  if (!board || !unit) {
    const actual = 'frames' in historicalPanels[id].widths ? frames || '— ' + suffixVideo : '';
    return { ratio: '', target: '', actual };
  }
  const [label, count, suffix] = unit;
  const ratio = hz > 0 && Number.isFinite(hz) ? hz / board : 0;
  return {
    ratio: ratio ? ratio.toFixed(2) + '×' : '—',
    target: label + ' · ' + formatSignal(count) + ' ' + suffix,
    actual: frames || (ratio ? formatSignal(ratio * count) + ' ' + suffix : '—')
  };
}

// Assemble the portable guide from the installed open demo's metadata.
// No external request, transient measurements or local media enter this file.
export function archiveGuide(id: Historical) {
  const { label, variants: [demo] } = historicalExperiments[id];
  const { scope, media } = historicalPanels[id];
  const notes = archiveSignals(id, false).map(t =>
    '- **' + t.label + '** (' + t.pin + ', ' + t.bits + ' bit) — ' + t.note);
  return [
    '# ' + label + ' (' + instruments[id].year + ')',
    '## ' + demo.label,
    demo.description,
    instructions[id],
    '## Hardware',
    scope,
    ...(media ? ['Open ROM accepts ' + media + '. Reset keeps a local image. Eject restores ' + demo.label + '.'] : []),
    '## Signals',
    notes.join('\n'),
    'Choose **Model source** in the archive to download the hardware, program and build instructions.',
    '[Open ' + label + ' in the hardware archive](https://circt.io/simulator/#archive/' + id + ')',
    '[Historical systems guide](https://circt.io/docs/reference/historical-systems)'
  ].join('\n\n') + '\n';
}
