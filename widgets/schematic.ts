import { html, nothing, render } from 'lit-html';
import { unsafeHTML } from 'lit-html/directives/unsafe-html.js';
import { renderComponentSchematic, renderProbeSchematic, type ProbeReading, type ProbeRoute } from '@circt/visualizer';
import { titles, type Demo, type Sample } from './protocol';
import { icon } from './icons';
import { showWidgetDialog } from './dialog';
import { MAX_PROBES } from './options';
import schematics from './models/schematics.json';

export type Pin = { label: string; bits: number };
type Routes = Record<Demo, Record<string, Omit<ProbeRoute, 'id'>>>;
const wiring: Routes = schematics;

interface SchematicState {
  demo: Demo;
  names: readonly string[];
  active: string;
  selected: Sample;
  previous?: Sample;
  unit: string;
  compact: boolean;
  collapsed: boolean;
  history: boolean;
  format(name: string, value: number): string;
  pick(name: string): void;
  toggle(): void;
  edit?: () => void;
}

export function schematicView(state: SchematicState) {
  const { demo, names, active, selected, previous, compact, collapsed, history, unit, format, pick, toggle, edit } = state;
  const { pins, ticks } = selected;
  const readings: Record<string, ProbeReading> = {};
  const routes = names.map(id => {
    const connection = wiring[demo][id];
    const value = pins[id];
    const prior = previous?.pins[id];
    if (value !== undefined) readings[id] = {
      text: format(id, value), high: value !== 0, changed: prior !== undefined && prior !== value
    };
    return { ...connection, id, label: id };
  });
  const scene = { title: titles[demo] + ' · ' + unit + ' ' + ticks, probe: active, routes, compact };
  const component = demo === 'counter' || demo === 'register' || demo === 'ram' || demo === 'alu';
  const graphic = collapsed ? '' : component ? renderComponentSchematic(demo, scene, readings)
    : renderProbeSchematic(scene, readings);
  const wire = (e: Event) => {
    const id = (e.target as Element).closest('[data-signal]')?.getAttribute('data-signal');
    if (id && names.includes(id)) pick(id);
  };
  const hint = (id: string) => {
    const { from, to, net, bits } = wiring[demo][id];
    return from.block + '.' + from.port + ' → ' + to.block + '.' + to.port +
      ' · ' + net + ' (' + bits + ' bit' + (bits === 1 ? '' : 's') + ') · ' + (readings[id]?.text ?? 'unavailable');
  };
  return html`<section class="schematic" aria-label="Schematic" data-tick=${ticks} ?data-history=${history}>
    <div class="schematic-tools">
      <button class="schematic-toggle" type="button" aria-expanded=${String(!collapsed)}
        aria-label="Schematic" @click=${toggle}>
        <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true"><path d="m4 6 4 4 4-4" fill="none" stroke="currentColor" stroke-width="1.8"/></svg>
        Schematic
      </button>
      <span>${history ? 'At ' : ''}${unit} ${ticks}</span>
      ${edit ? html`<button class="edit-probes" type="button" aria-label="Edit probes" @click=${edit}>
        <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.45" aria-hidden="true">
          <path d="M1 4h5m3 0h6M1 12h8m3 0h3"/><circle cx="7" cy="4" r="2"/><circle cx="10" cy="12" r="2"/>
        </svg>Probes <b>${names.length}</b>
      </button>` : nothing}
    </div>
    ${collapsed ? nothing : html`<div class="net-drawing" ?data-component=${component} @click=${wire}>
      ${unsafeHTML(graphic)}
      <div class="net-actions">
        ${names.map(name => html`<button type="button" class="net-action" aria-pressed=${String(name === active)}
          aria-label=${'Inspect ' + name} title=${hint(name)} @click=${() => pick(name)}></button>`)}
      </div>
    </div>
    <div class="net-info" title=${hint(active)}>
      <span aria-hidden="true"></span><strong>${active}</strong>
      <small>${wiring[demo][active].net !== active ? wiring[demo][active].net + ' · ' : ''}${wiring[demo][active].bits} bit</small>
      <output>${readings[active]?.text ?? 'Unavailable'}</output>
    </div>`}
  </section>`;
}

interface ProbeChooser {
  demo: Demo;
  available: readonly string[];
  selected: readonly string[];
  defaults: readonly string[];
  definitions: Record<string, Pin>;
  apply(names: string[]): void;
}

// Selection stays local until Apply, and Cancel or Escape never mutates a live probe.
export function chooseProbes({ demo, available, selected, defaults, definitions, apply }: ProbeChooser) {
  const dialog = document.createElement('dialog');
  dialog.className = 'probe-dialog';
  dialog.setAttribute('aria-label', 'Schematic probes');
  document.body.append(dialog);
  const chosen = new Set(selected);
  let filter = '';
  const draw = () => {
    const needle = filter.trim().toLowerCase();
    const visible = available.filter(id => {
      const { net, from, to } = wiring[demo][id];
      return [id, definitions[id].label, net, from.block, to.block]
        .some(field => field.toLowerCase().includes(needle));
    });
    render(html`
      <div class="dialog-title"><b>Schematic probes</b>
        <button aria-label="Close" @click=${() => dialog.close()}>${icon('close')}</button></div>
      <p aria-live="polite">${chosen.size} of ${MAX_PROBES} probes selected for both views.</p>
      ${available.length > MAX_PROBES ? html`<input type="search" class="probe-filter" aria-label="Filter probes"
        placeholder="Filter by signal or module" autocomplete="off" spellcheck="false" .value=${filter}
        @input=${(e: Event) => { filter = (e.target as HTMLInputElement).value; draw(); }}>` : nothing}
      <div class="probe-options">
        ${!visible.length ? html`<p role="status">No matching signals</p>` : nothing}
        ${visible.map(id => html`<label>
          <input type="checkbox" aria-label=${id} .checked=${chosen.has(id)}
            ?disabled=${!chosen.has(id) && chosen.size >= MAX_PROBES}
            @change=${(event: Event) => {
              if ((event.target as HTMLInputElement).checked) chosen.add(id);
              else chosen.delete(id);
              draw();
            }}>
          <span><code>${id}</code><small>${definitions[id].label} · ${wiring[demo][id].bits} bit</small></span>
        </label>`)}
      </div>
      <div class="dialog-footer">
        <button @click=${() => {
          filter = '';
          chosen.clear();
          for (const name of defaults) if (available.includes(name)) chosen.add(name);
          if (!chosen.size) chosen.add(available[0]);
          draw();
        }}>Defaults</button>
        <button @click=${() => dialog.close()}>Cancel</button>
        <button class="primary" ?disabled=${!chosen.size} @click=${() => { apply([...chosen]); dialog.close(); }}>Apply</button>
      </div>`, dialog);
  };
  draw();
  dialog.addEventListener('close', () => dialog.remove(), { once: true });
  showWidgetDialog(dialog);
}
