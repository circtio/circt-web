import { isHistorical, type Historical } from '../processors/history';

// Only built-in designs may be selected by a fragment. Never treat a
// fragment as a path to a model, a cartridge or an execution plan.
export function archiveRoute(hash: string): Historical | undefined {
  if (hash === '#archive' || hash === '#archive/') return 'atari2600';
  const id = hash.startsWith('#archive/') && hash.slice('#archive/'.length);
  return isHistorical(id) ? id : undefined;
}
