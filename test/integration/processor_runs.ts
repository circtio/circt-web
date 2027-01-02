import { readFileSync } from 'node:fs';
import { isHistorical } from '../../app/components/processors/history';

// A finite guest must reach its verified terminal status. Other historical
// boards keep clocking after their demo, even when the display is idle.
export function isInteractiveHistorical(runner: string): boolean {
  if (!isHistorical(runner)) return false;
  const file = new URL(`../../assets/processors/${runner}/provenance.json`, import.meta.url);
  const { checks } = JSON.parse(readFileSync(file, 'utf8'));
  return !Object.hasOwn(checks, 'status');
}
