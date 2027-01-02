// SPDX-License-Identifier: MIT
import { html, nothing, render } from 'lit';
import { keyed } from 'lit/directives/keyed.js';
import type { PanelPins } from '../processors/historical_devices';
import { HistoricalDisplay } from '../processors/historical_display';
import { historicalExperiments } from '../processors/historical_models';
import type { Historical } from '../processors/history';
import { instruments } from '../processors/instruments';
import type { RunSpeed } from '../sim/services/speed';
import { archiveGroups, archiveGuide, archiveName, archiveRate, archiveSignals, formatSignal, instructions } from './catalog';
import { ARCHIVE_STYLE } from './style';

export interface ArchiveSnapshot {
  pins: PanelPins;
  running: boolean;
  cycles: number;
  hz: number;
  speed: RunSpeed;
  fps?: number;
}

export interface ArchiveActions {
  select(id: Historical): void;
  back(): void;
  open(): void;
  toggle(): void;
  step(): void;
  reset(): void;
  speed(mode: 'normal' | 'max'): void;
  input(word: number, start: boolean): void;
  media(bytes: Uint8Array | null): Promise<boolean>;
  retry?(): void;
}

export interface ArchivePanel {
  show(id: Historical, simId: string, simLabel?: string): void;
  update(snapshot: ArchiveSnapshot): void;
  busy(value: boolean): void;
  error(message: string): void;
  release(): void;
  hide(): void;
  dispose(): void;
}

const arrow = html`<svg class="ui-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 12H20M14 6L20 12L14 18"/></svg>`;
const download = html`<svg class="ui-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3V16M7 11L12 16L17 11M4 16V20H20V16"/></svg>`;
const brand = html`<div class="archive-brand">
  <svg aria-hidden="true" width="30" height="30" viewBox="0 0 42 40" fill="none">
    <g stroke="currentColor" stroke-width="4.2" stroke-linejoin="round" stroke-linecap="round">
      <path d="M35 4H13L3 14v12l10 10h22"/><path d="M30 12H16l-5 5v6l5 5h14M19 20h18"/>
    </g>
    <g fill="currentColor">
      <circle cx="35" cy="4" r="3.5"/><circle cx="35" cy="36" r="3.5"/>
      <circle cx="30" cy="12" r="3.5"/><circle cx="30" cy="28" r="3.5"/><circle cx="37" cy="20" r="3.5"/>
    </g>
  </svg><b>CIRCT</b><span>Hardware archive</span>
</div>`;

function resources(id: Historical) {
  const path = './assets/processors/' + id + '/';
  const guide = 'data:text/markdown;charset=utf-8,' + encodeURIComponent(archiveGuide(id));
  const licenses = [
    ['NOTICE', 'Credits'], ['LICENSE.hardware', 'Hardware'], ['LICENSE.workspace', 'Demo'],
    ['LICENSE.web', 'Simulator'], ['LICENSE.runtime', 'Runtime']
  ];
  return html`<div class="archive-files">
      <a href=${path + 'source.tar.gz'} download=${id + '-source.tar.gz'}>Model source ${download}</a>
      <a href=${guide} download=${id + '-guide.md'}>Guide ${download}</a>
    </div>
    <details class="archive-credits">
      <summary>Credits &amp; licenses</summary>
      <div>${licenses.map(([file, label]) => html`
        <a href=${path + file} download=${id + '-' + file + '.txt'}>${label} ${download}</a>
      `)}</div>
    </details>`;
}

// The display is also used by the full simulator. Only its host changes:
// all commands go through the controller and all values come from the same
// hardware snapshots, including while inspecting a paused board.
export function createArchivePanel(container: HTMLElement, actions: ArchiveActions): ArchivePanel {
  let active: Historical | undefined;
  let display: HistoricalDisplay | undefined;
  let snapshot: ArchiveSnapshot | undefined;
  let sim = '', simName = '', problem = '';
  let locked = false, hex = false, local = false;
  let beforeLock: HTMLElement | null = null;
  let displayRoot: HTMLElement | undefined;
  let inspector: HTMLElement | undefined;
  let bindings: AbortController | undefined;

  function link(event: MouseEvent, id: Historical) {
    if (event.button || event.shiftKey || event.altKey || event.ctrlKey || event.metaKey) return;
    event.preventDefault();
    if (!locked && id !== active) actions.select(id);
  }

  function controls() {
    if (!active || !inspector) return;
    const id = active, p = snapshot?.pins;
    const unavailable = !snapshot || !!problem;
    const disabled = locked || unavailable;
    const hz = snapshot?.hz ?? 0;
    const rate = archiveRate(id, hz, snapshot?.fps);
    const running = snapshot?.running;
    const speed = snapshot?.speed;
    const signals = archiveSignals(id, !!p?.localMedia);
    render(html`<div class="archive-meter">
        <div><span>Board clocks</span><b id="archiveClocks">${formatSignal(snapshot?.cycles)}</b></div>
        <div><span>Board Hz</span><b id="archiveHz">${hz > 0 ? formatSignal(hz) : '—'}</b></div>
      </div>
      <div class="archive-speed" role="group" aria-label="Clock speed">
        <button id="archiveNormal" ?disabled=${disabled} aria-pressed=${String(speed === 'normal')}
          @click=${() => actions.speed('normal')}>${rate.target ? 'Original' : 'Normal'}</button>
        <button id="archiveMax" ?disabled=${disabled} aria-pressed=${String(speed === 'max')}
          @click=${() => actions.speed('max')}>Max</button>
      </div>
      ${speed === 'slow' ? html`<div class="archive-target">Slow playback</div>` : nothing}
      ${rate.ratio || rate.actual ? html`<div class="archive-rate">
        <strong>${rate.ratio}</strong><span>${rate.actual}</span>
      </div>` : nothing}
      ${rate.target ? html`<div class="archive-target">${rate.target}</div>` : nothing}
      <div class="archive-controls" role="group" aria-label="Board controls" aria-disabled=${String(disabled)}>
        <button id="archiveRun" class="archive-primary" ?disabled=${unavailable} @click=${() => !locked && actions.toggle()}>
          ${running ? 'Pause' : p?.peek('status') ? 'Replay' : 'Run'}
        </button>
        <button id="archiveStep" ?disabled=${unavailable} @click=${() => !locked && actions.step()}>Step</button>
        <button id="archiveReset" ?disabled=${unavailable} @click=${() => !locked && actions.reset()}>Reset</button>
      </div>
      <div class="archive-signal-title">
        <h2>Signals</h2>
        <button id="archiveFormat" title=${hex ? 'Switch to decimal' : 'Switch to hexadecimal'}
          @click=${() => { hex = !hex; controls(); }}>${hex ? 'HEX' : 'DEC'}</button>
      </div>
      <div class="archive-signals">
        ${signals.map(t => html`<details data-archive-signal=${t.pin}>
          <summary><span>${t.label}</span><b>${formatSignal(p?.peek(t.pin), hex)}</b></summary>
          <p>${t.note} <code>${t.pin} · ${t.bits} bit</code></p>
        </details>`)}
      </div>`, inspector);
  }

  function view() {
    if (!active || !displayRoot) return;
    const id = active, model = historicalExperiments[id], demo = model.variants[0];
    const back = 'Back to ' + simName, open = 'Open ' + archiveName(id) + ' in simulator';
    const same = sim === id;
    const note = local ? (id === 'atari2600'
      ? 'Use the arrow keys to steer. Z fires, S selects and Enter presses Game Reset.'
      : 'Choose About for supported images. Demo ROM downloads the original program.') : instructions[id];
    container.setAttribute('aria-busy', String(locked || (!snapshot && !problem)));
    render(html`<style>${ARCHIVE_STYLE}</style>
      <header class="archive-head"><div class="archive-wrap">
        ${brand}
        <div class="archive-actions">
          <button id="archiveBack" title=${back} aria-label=${back} ?hidden=${!sim || (same && !problem)}
            ?disabled=${locked} @click=${() => actions.back()}>${arrow}<span>${back}</span></button>
          <button id="archiveOpen" class="archive-primary" title=${open} aria-label=${open}
            ?disabled=${locked || !snapshot || !!problem} @click=${() => actions.open()}>
            <span>Open <span class="archive-long">${same ? nothing : archiveName(id) + ' '}</span>in simulator</span>${arrow}
          </button>
        </div>
      </div></header>
      <main class="archive-wrap archive-layout" aria-label="Hardware archive">
        <nav id="archiveSystems" aria-label="Hardware systems" aria-disabled=${String(locked)}>
          ${archiveGroups.map(g => html`<h2>${g.title}</h2>
            ${g.ids.map(key => html`<a href=${'#archive/' + key} data-archive-id=${key}
                aria-current=${id === key ? 'page' : nothing} @click=${(e: MouseEvent) => link(e, key)}>
              <span>${archiveName(key)}</span><time>${instruments[key].year}</time>
            </a>`)}`)}
        </nav>
        <article aria-labelledby="archiveTitle">
          <select id="archiveSelect" aria-label="Choose system" ?disabled=${locked}
            @change=${(e: Event) => actions.select((e.currentTarget as HTMLSelectElement).value as Historical)}>
            ${archiveGroups.map(g => html`<optgroup label=${g.title}>
              ${g.ids.map(key => html`<option value=${key} .selected=${id === key}>${historicalExperiments[key].label}</option>`)}
            </optgroup>`)}
          </select>
          <h1 id="archiveTitle" tabindex="-1">${local ? model.label : demo.label}</h1>
          <p class="archive-intro">${local ? 'Running a local image. Reset keeps this file. Eject restores ' + demo.label + '.' : demo.description}</p>
          <div class="archive-box">
            ${displayRoot}
            ${problem ? html`<div class="archive-message" role="alert">
              <p>${problem}</p>
              <button @click=${() => actions.retry ? actions.retry() : actions.select(id)}>Try again</button>
            </div>` : !snapshot ? html`<div class="archive-message" role="status">Starting ${model.label}…</div>` : nothing}
          </div>
          <p class="archive-note">${note}</p>
        </article>
        <section id="archiveInspect" aria-label="Clock controls and signal inspector">
          ${inspector}
          ${keyed(id, resources(id))}
        </section>
      </main>`, container);
    // Read-only instruments already guard their Replay event. Making the
    // entire display inert invalidates layout for every signal and digit.
    const inputs = locked && displayRoot.querySelector('input, select, textarea, button:not([data-toggle])');
    displayRoot.inert = !snapshot || !!problem || !!inputs;
  }

  function release() { display?.release(); }

  function detach() {
    release();
    display?.dispose();
    bindings?.abort();
    bindings = undefined;
    display = undefined;
    displayRoot = undefined;
    inspector = undefined;
    active = undefined;
    snapshot = undefined;
    local = false;
  }

  function hide() {
    beforeLock = null;
    detach();
    container.hidden = true;
    container.removeAttribute('aria-busy');
    render(nothing, container);
  }

  function show(id: Historical, simId: string, simLabel?: string) {
    const entering = !active;
    detach();
    active = id;
    sim = simId;
    simName = simLabel || simId;
    locked = false;
    problem = '';
    displayRoot = document.createElement('div');
    displayRoot.id = 'archiveDisplay';
    inspector = document.createElement('div');
    bindings = new AbortController();
    const { signal } = bindings;
    display = new HistoricalDisplay(displayRoot, id);
    displayRoot.addEventListener('panel-toggle', () => { if (!locked) actions.toggle(); }, { signal });
    displayRoot.addEventListener('panel-input', event => {
      const { word, start } = (event as CustomEvent<{ word: number; start: boolean }>).detail;
      if (!locked) actions.input(word, start);
    }, { signal });
    displayRoot.addEventListener('panel-media', async event => {
      const { bytes, done } = (event as CustomEvent<{ bytes: Uint8Array | null; done(ok: boolean): void }>).detail;
      try { done(!locked && await actions.media(bytes)); }
      catch { done(false); }
    }, { signal });
    container.hidden = false;
    view();
    controls();
    container.scrollTop = 0;
    if (entering) container.querySelector<HTMLElement>('#archiveTitle')?.focus({ preventScroll: true });
  }

  return {
    show, release, hide, dispose: hide,
    update(next) {
      if (!active || problem) return;
      // The worker facade is stable and its getters advance in place.
      const refresh = !snapshot || local !== !!next.pins.localMedia;
      local = !!next.pins.localMedia;
      snapshot = next;
      if (refresh) view();
      display?.paint(next.pins, next.running);
      controls();
    },
    busy(value) {
      if (!active || value === locked) return;
      if (value) {
        const target = document.activeElement;
        beforeLock = target instanceof HTMLElement && container.contains(target) ? target : null;
        release();
      }
      locked = value;
      view();
      controls();
      if (!value) {
        // Clock controls keep focus via aria-disabled. Restore a physical
        // input only if the user didn't move focus during the request.
        if (document.activeElement === document.body) beforeLock?.focus({ preventScroll: true });
        beforeLock = null;
      }
    },
    error(message) {
      if (!active) return;
      release();
      problem = message;
      locked = false;
      view();
      controls();
    }
  };
}
