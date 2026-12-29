import type { Machine } from '../machine';
import { accepts, checkpointFor } from './catalog';
import type { Book, Values } from './types';

/** Restore from reset. Reapplying inputs at tick zero also resets RAM and
 * external I/O before executing a different workload on the same machine. */
export function replay(machine: Machine, book: Book, tick: number, settings: Values = {}) {
  if (!Number.isSafeInteger(tick) || tick < 0 || tick > book.limit) throw new RangeError('Invalid time');
  machine.apply({ type: 'reset' });
  for (const [name, value] of Object.entries(settings)) {
    const input = book.inputs.find(item => item.name === name);
    if (!input || !accepts(input, value)) throw new RangeError('Invalid input ' + name);
    if (value !== input.value) machine.apply({ type: 'control', name, value });
  }
  return machine.apply({ type: 'control', name: 'seek', value: tick });
}

export function restore(machine: Machine, book: Book, id?: string, inputs?: Values, tick?: number) {
  const point = checkpointFor(book, id);
  if (!point) throw new RangeError('Unknown checkpoint');
  return replay(machine, book, tick ?? point.tick, { ...point.inputs, ...inputs });
}
