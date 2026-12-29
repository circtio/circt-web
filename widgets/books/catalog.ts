import handheld from './game-boy/config';
import riscv from './risc-v/config';
import apple from './apple-ii/config';
import mos from './mos-6502/config';
import cpu8 from './cpu8/config';
import foundations from './foundations/config';
import type { Demo } from '../protocol';
import type { Book, Stimulus, Values } from './types';

// Pure data for the loader and the inspector. Asset paths and factories
// stay in the worker. A program name alone is ambiguous across processors.
export const books: Book[] = [foundations, cpu8, mos, apple, handheld, riscv];

export function bookFor(demo: Demo, preset = '') {
  return books.find(item => item.demo === demo && item.preset === preset);
}

export function checkpointFor(book: Book, id = '') {
  return id ? book.checkpoints.find(item => item.id === id) : book.checkpoints[0];
}

export function accepts(input: Stimulus, value: number) {
  return Number.isSafeInteger(value) && (input.choices
    ? input.choices.some(([n]) => n === value)
    : value >= input.min && value <= input.max);
}

export function timeLimit(book: Book, values: Values) {
  return book.limits?.find(({ when }) =>
    Object.entries(when).every(([k, v]) => values[k] === v))?.max ?? book.limit;
}
