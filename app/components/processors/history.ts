import { historicalExperiments, historicalPanels } from './historical_models';

export type Historical = keyof typeof historicalExperiments;
export const historicIds = Object.keys(historicalExperiments) as Historical[];

export function isHistorical(id: unknown): id is Historical {
  return typeof id === 'string' && Object.hasOwn(historicalExperiments, id);
}

// Match Machine::Switch in the corresponding source for each model.
export const padBits = { Left: 1, Right: 2, Up: 4, Down: 8, Fire: 16, B: 16, Cross: 16, Trace: 16, Start: 32, Select: 64 };
export type Control = keyof typeof padBits;

export function validateMedia(id: string, bytes: Uint8Array) {
  if (!isHistorical(id) || !historicalPanels[id].media || !(bytes instanceof Uint8Array)) {
    throw new Error('This machine does not accept an external image.');
  }
  const n = bytes.byteLength;
  if (id === 'atari2600' && [2048, 4096, 8192, 16384, 32768].includes(n)) return;
  if (id === 'amiga' && (n === 262144 || n === 524288)) return;
  if (id === 'psx' && n === 524288) return;
  if (id === 'snes' && n >= 32768 && n <= 4194304 && n % 32768 === 0 &&
      (bytes[0x7fd5] & 0xef) === 0x20 && bytes[0x7fd6] === 0) return;
  throw new Error('Expected ' + historicalPanels[id].media + (id === 'snes'
    ? ' without a copier header, save RAM or expansion chips.' : '.'));
}
