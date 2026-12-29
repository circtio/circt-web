import type { Demo, Sample } from './protocol';

export class Samples {
  rows: Sample[] = [];
  readonly unit: string;
  private readonly vectors: boolean;

  constructor(demo: Demo, unit?: string) {
    this.vectors = demo === 'adder' || demo === 'gates';
    this.unit = unit ?? (this.vectors || demo === 'pipeline' || demo === 'alu' ? 'vector' :
      demo === 'gameboy' ? 'dot' : demo === 'mos6502' ? 'read' : 'clock');
  }

  /** Registered pin names and numeric samples only. An empty field means
   * the pin was unavailable at that observation, distinct from zero. */
  csv(signals: readonly string[]) {
    const lines = [[this.unit, ...signals].join(',')];
    for (const { ticks, pins } of this.rows) {
      lines.push([ticks, ...signals.map(name => pins[name])].join(','));
    }
    return lines.join('\r\n') + '\r\n';
  }

  record(sample: Sample) {
    const { pins, ticks, trace } = sample;
    // Some machines replay a deterministic trace after each change of program.
    if (trace?.length) this.rows = trace.slice(-64).map(({ pins, ticks }) => ({ pins, ticks }));
    const last = this.rows.at(-1);
    if (last && !this.vectors && ticks < last.ticks) this.rows = [];
    if (last && ticks === last.ticks && !this.vectors) this.rows.pop();
    if (last && this.vectors && Object.keys(pins).every(k => last.pins[k] === pins[k])) return;
    this.rows.push({ pins, ticks: this.vectors ? (last?.ticks ?? -1) + 1 : ticks });
    if (this.rows.length > 64) this.rows.shift();
  }
}
