import { html, nothing } from 'lit-html';
import { live } from 'lit-html/directives/live.js';
import { accepts, timeLimit } from './catalog';
import { icon } from '../icons';
import type { Book, Checkpoint, Stimulus, Values } from './types';
import type { Sample } from '../protocol';
import names from '../models/probe_names.json';

type Controls = {
  pause(): void;
  change(name: string, value: number): void;
  jump(id: string): void;
  restore(): void;
};

function format(n: number, digits?: number) {
  if (n === undefined) return '—';
  return digits ? '0x' + (n >>> 0).toString(16).toUpperCase().padStart(digits, '0') : String(n);
}

function numeric(input: Stimulus, current: number, controls: Controls) {
  const { name, hex, label, choices } = input;
  if (choices) return html`<select aria-label=${label} name=${name} data-input=${name} @change=${(e: Event) =>
    controls.change(name, Number((e.currentTarget as HTMLSelectElement).value))}>
    ${choices.map(([value, title]) => html`<option value=${value} .selected=${current === value}>${title}</option>`)}
  </select>`;
  const range = format(input.min, hex) + '…' + format(input.max, hex);
  function commit(e: Event) {
    e.preventDefault();
    const field = (e.currentTarget as HTMLFormElement).elements.namedItem(name) as HTMLInputElement;
    const text = field.value.trim().replace(/^\$/, '0x');
    const n = /^(?:0x[\da-f]+|0b[01]+|-?\d+)$/i.test(text) ? Number(text) : NaN;
    if (!accepts(input, n)) {
      field.setCustomValidity('Enter ' + label + ' in ' + range + '. Use 0x for hex.');
      field.reportValidity();
      return;
    }
    field.value = format(n, hex);
    if (current !== n) controls.change(name, n);
  }
  return html`<form @submit=${commit}>
    <input type="text" data-input=${name} name=${name} .value=${live(format(current, hex))}
      inputmode=${!hex && input.min >= 0 ? 'numeric' : 'text'} spellcheck="false"
      autocomplete="off" title=${range + ' · decimal or 0x hex'}
      aria-label=${label} @focus=${(e: FocusEvent) => {
        controls.pause();
        (e.currentTarget as HTMLInputElement).select();
      }} @input=${(e: Event) => (e.currentTarget as HTMLInputElement).setCustomValidity('')}
      @change=${(e: Event) => (e.currentTarget as HTMLInputElement).form?.requestSubmit()}
      @keydown=${(e: KeyboardEvent) => {
        if (e.key !== 'Escape') return;
        const field = e.currentTarget as HTMLInputElement;
        field.value = format(current, hex);
        field.setCustomValidity('');
      }}>
  </form>`;
}

export function programView(book: Book, point: Checkpoint, sample: Sample, controls: Controls, inspect: boolean) {
  const { pins, ticks } = sample;
  const unit = book.unit[0].toUpperCase() + book.unit.slice(1);
  const seek = (tick: number) => controls.change('seek', tick);
  const visible = (item: { visibleWhen?: Values }) =>
    !item.visibleWhen || Object.entries(item.visibleWhen).every(([k, v]) => pins[k] === v);
  const limit = timeLimit(book, pins);
  const reading = (item: Book['readings'][number]) => {
    const { pin, label, hex } = item;
    const value = html`<span>${label}</span><output data-pin=${pin}>${format(pins[pin], hex)}</output>`;
    return inspect && names[book.demo].includes(pin)
      ? html`<button data-watch=${pin} title=${'Inspect ' + pin}>${value}</button>`
      : html`<div>${value}</div>`;
  };
  return html`<section class="program" aria-label=${book.title} data-program=${book.id} data-ticks=${ticks}>
    <div class="locations">
      <select aria-label="Jump to checkpoint" data-action="jump" @change=${(e: Event) => {
        controls.jump((e.currentTarget as HTMLSelectElement).value);
      }}>
        ${book.checkpoints.map(p => html`<option value=${p.id} .selected=${p.id === point.id}>
          ${p.tick} · ${p.label}</option>`)}
      </select>
      <button data-action="restore" title="Restore the opening inputs, time and probes" @click=${controls.restore}>
        ${icon('reset')} Restore
      </button>
    </div>
    <div class="seek-time">
      <span>${unit}</span>${numeric({ name: 'seek', label: unit, min: 0, max: limit, value: 0 }, ticks, controls)}
      <input type="range" min="0" max=${limit} step="1" aria-label=${'Seek by ' + book.unit}
        .value=${live(String(ticks))} @pointerdown=${controls.pause}
        @change=${(e: Event) => seek((e.currentTarget as HTMLInputElement).valueAsNumber)}>
      <span>${limit}</span>
    </div>
    <div class="readings">${book.readings.filter(visible).map(reading)}</div>
    <div class="stimuli">
      ${book.inputs.filter(visible).map(input => html`<div class="stimulus">
        <span>${input.label}</span>${numeric(input, pins[input.name], controls)}
      </div>`)}
    </div>
    ${sample.pixels ? html`<canvas class="program-lcd" width="160" height="144" aria-label="Game Boy LCD output"></canvas>` : nothing}
    ${sample.text !== undefined ? html`<pre class="program-text" aria-label="Program output">${sample.text}</pre>` : nothing}
  </section>`;
}
