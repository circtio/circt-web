import type { Demo } from '../protocol';

export type Values = Record<string, number>;
export type Stimulus = { name: string; label: string; value: number; hex?: number; visibleWhen?: Values }
  & ({ min: number; max: number; choices?: never } | { choices: [number, string][] });
export type Checkpoint = {
  id: string;
  label: string;
  tick: number;
  probes: string[];
  inputs?: Values;
  expect: Values;
};
export interface Book {
  id: string;
  demo: Demo;
  preset: string;
  title: string;
  unit: 'clock' | 'dot' | 'tick';
  limit: number;
  limits?: { when: Values; max: number }[];
  inputs: Stimulus[];
  readings: { pin: string; label: string; hex?: number; visibleWhen?: Values }[];
  checkpoints: Checkpoint[];
  tests: { name: string; tick: number; inputs?: Values; expect: Values }[];
}
