import { html, nothing, svg } from 'lit';
import { isAo486Runner } from '../../ao486/preset';
import { isProcessor } from '../../processors/experiments';
import { isHistorical } from '../../processors/history';
import { RUNNER_ORDER } from '../../runner/config/presets';
import { historicalPanels } from '../../processors/historical_models';
import { instruments } from '../../processors/instruments';
import { DEFAULT_RUN_SPEED } from '../../sim/services/speed';
import { eventTotal, systemComponents } from '../../ao486/system_activity';
import type { ActivitySnapshot } from '../lib/activity';
import { blocksFor, boards, demos, describeBlock, isSerial, viewLink, type Block, type Demo, type MapTarget, type Runner } from '../lib/catalog';
import { formatValue, hex, type BoardHistory, type History, type MemoryActivity } from '../lib/history';
import { boardMap } from './board_map';

const iconPaths = {
  input: 'M2 5h20v14H2z M5 9h1m3 0h1m3 0h1m3 0h1 M5 12h1m3 0h1m3 0h1m3 0h1 M8 15h8',
  memory: 'M2 6h20v11H2z M5 9v5m4-5v5m4-5v5m4-5v5 M5 17v2m4-2v2m4-2v2m4-2v2',
  cpu: 'M5 5h14v14H5z M9 9h6v6H9z M9 2v3m6-3v3M9 19v3m6-3v3M2 9h3m-3 6h3m14-6h3m-3 6h3',
  sound: 'M3 9h4l5-4v14l-5-4H3z M15 8q4 4 0 8 M18 5q7 7 0 14',
  display: 'M2 4h20v13H2z M12 17v3 M7 20h10',
  floppy: 'M3 3h14l4 4v14H3z M7 3v6h9V3 M14 5v2 M7 21v-8h10v8 M10 16h4',
  bus: 'M3 8h18l-4-4 M21 16H3l4 4',
  serial: 'M3 4h18v16H3z M6 8l4 4-4 4m6-1h5',
  joypad: 'M5 7h14l3 12h-4l-3-3H9l-3 3H2z M6 11h4m-2-2v4m7-1h.5m2-2h.5',
  arrow: 'M4 12h16m-6-6 6 6-6 6',
  close: 'M5 5l14 14M19 5 5 19'
};

function icon(type: keyof typeof iconPaths) {
  return html`<svg class="ui-icon" aria-hidden="true" viewBox="0 0 24 24"><path d=${iconPaths[type]}/></svg>`;
}

function wire(path: string, block: Block, snapshot?: ActivitySnapshot) {
  const strength = snapshot?.[block].level || 0;
  return svg`<g data-block=${block}>
    <path class="map-wire" d=${path}></path>
    <path class="map-pulse" style=${`opacity:${strength.toFixed(1)}`} d=${path}></path>
  </g>`;
}

interface MapProps {
  runner: Runner;
  snapshot?: ActivitySnapshot;
  focus?: MapTarget;
  demo?: Demo;
  program?: string;
  sampling: boolean;
  complete?: boolean;
  bootFile?: string;
  board?: BoardHistory;
  histories?: ReadonlyMap<Block, History>;
  startupKey?: boolean;
  promptReached?: boolean;
  select: (block: MapTarget) => void;
  clear: () => void;
  toggle: () => void;
  explore: () => void;
}

function mapHint(runner: Runner, block: Block, snapshot?: ActivitySnapshot) {
  if (!snapshot) return '—';
  const reading = snapshot[block];
  const value = formatValue(reading);
  if (isProcessor(runner)) {
    if (reading.value == null) return '—';
    if (runner === 'nvdla' && block !== 'memory') {
      return block === 'input' ? (['Identity', 'Edges', 'Sharpen', 'MNIST'][reading.value] ?? '—')
        : reading.value.toLocaleString('en-US') + (block === 'display' ?
          (snapshot.input.value === 3 ? ' / 8,240' : ' / 512') : '');
    }
    if (block === 'bus' || (runner === 'boom' && (block === 'display' || block === 'cpu')) ||
      (runner === 'a2o' && block === 'input') || (runner === 'sparc_t1' && (block === 'cpu' || block === 'memory'))) {
      return reading.value.toLocaleString('en-US');
    }
    return hex(reading.value, Math.ceil(reading.bits / 4));
  }
  if (runner === 'sparc64') {
    if (reading.value == null) return block === 'display' ? 'Pending' : '—';
    if (block === 'bus') return reading.value + ' ACK';
    if (block === 'display') return reading.value.toLocaleString('en-US');
    return hex(reading.value, 4);
  }
  if (isAo486Runner(runner)) {
    if (block === 'floppy') {
      const { lastLba } = snapshot.floppy;
      return lastLba != null ? `LBA ${lastLba}` : reading.value === 0 ? 'Idle' : '—';
    }
    if (block === 'input') return reading.value == null ? '—' : `${value} ${reading.value === 1 ? 'key' : 'keys'}`;
    if (block === 'display') return reading.level ? 'Updated' : '80 × 25';
    if (block === 'memory' && snapshot.operation && reading.value != null) {
      return `${snapshot.operation === 'write' ? 'W' : 'R'} ${value}`;
    }
  }
  if (reading.value == null) {
    if (runner === 'generic') return '—';
    if (block === 'input') return reading.level ? reading.label : 'Ready';
    if (block === 'display') return reading.level ? 'Updated' : 'Screen RAM';
    return '—';
  }
  if (reading.bits === 1) return reading.value ? 'High · 1' : 'Low · 0';
  if (block === 'cpu' && reading.label === 'PC') return `PC ${value}`;
  if (block === 'display' && reading.label === 'Frame') return `Frame ${value}`;
  if (block === 'display' && isSerial(runner)) return `${value} B`;
  return value;
}

export function systemMap({ runner, snapshot, focus, demo, program, sampling, complete, bootFile, board, histories, startupKey, promptReached, select, clear, toggle, explore }: MapProps) {
  const fullSystem = runner === 'ao486';
  const blocks = blocksFor(runner);
  const generic = runner === 'generic';
  const serial = isSerial(runner);
  const dual = runner === 'sparc64';
  const leftTop = dual ? 'cpu' : 'input';
  const leftBottom = dual ? 'cpu1' : 'memory';
  const center = dual ? 'bus' : 'cpu';
  const auxiliary = dual ? 'memory' : blocks.sound ? 'sound' : blocks.floppy ? 'floppy' : 'bus';
  function node(block: Block) {
    const pads = block === 'cpu' && snapshot?.cpu.label === 'Pad events';
    const label = pads ? 'Pad events' : blocks[block];
    if (!label) return nothing;
    const reading = snapshot?.[block];
    const hint = mapHint(runner, block, snapshot);
    const title = startupKey && block === 'input' ? 'Includes one automatic Backspace during DOS startup'
      : reading ? `${reading.label} · ${hint}` : label;
    const symbol = block === 'cpu1' ? 'cpu'
      : dual && block === 'display' ? 'memory'
      : serial && (block === 'display' || block === 'input') ? 'serial'
      : runner === 'gameboy' && block === 'input' ? 'joypad' : block;
    return html`<button class="map-node ${block === center ? 'center-node' : ''}" data-block=${block} aria-pressed=${String(focus === block)}
        @click=${() => select(block)} title=${title}>
      <i class="map-light" style=${`--level:${(reading?.level || 0).toFixed(1)}`}></i>
      ${icon(symbol)}<strong>${label}</strong><span>${hint}</span>
      ${sampling ? html`<svg class="block-history" viewBox="0 0 192 28" preserveAspectRatio="none" aria-hidden="true">
        <path stroke="currentColor" stroke-width="3" d=${histories?.get(block)?.path() || ''}></path>
      </svg>` : nothing}
    </button>`;
  }
  const guide = demo && focus === demo.block ? demo : undefined;
  const device = fullSystem && systemComponents.find(d => d.id === focus);
  const count = device ? board?.activity?.[device.id].value : null;
  const dos = !program && isAo486Runner(runner) && focus === 'floppy';
  const title = dos && promptReached ? 'DOS prompt reached' : guide?.title || (focus && blocks[focus]) || program || boards[runner].name;
  const note = complete && guide?.id === 'mnist'
    ? 'The highest score wins. Try Draw to test your handwriting. The CNN recognized 9,940 of 10,000 MNIST test images.'
    : complete && (guide || !focus) ? 'The program has stopped. Choose Run to replay it or Reset to return to the first cycle.'
    : program && !focus ? 'The loaded program runs on this machine. Select a block to explore it or open Editor to follow the source.'
    : dos && promptReached ? 'Type VER to check the DOS version or DIR to list the files on drive A.'
    : dos && startupKey && bootFile === 'CONFIG.SYS' ? 'The keyboard sent Backspace to skip the DOS startup wait.'
    : dos && fullSystem && bootFile === 'CONFIG.SYS' ? 'DOS read CONFIG.SYS from drive A. Leave this tab visible to continue booting automatically.'
    : dos && bootFile ? `DOS read ${bootFile} from drive A. Wait for the A:\\> prompt before typing.`
    : dos && fullSystem ? 'The BIOS starts VGA, then reads drive A into RAM via DMA.'
    : startupKey && (focus === 'input' || focus === 'ps2') ? 'The first key was an automatic Backspace to skip the DOS startup wait. Type a command at the prompt.'
    : guide?.note || (focus ? describeBlock(runner, focus) : boards[runner].note);
  return html`
    <div class="board-heading">
      <h2>Diagram</h2>
      ${fullSystem && sampling ? html`<small class="board-key" title="Each counter shows events since reset. Bars show the last six seconds of running time.">Totals · Last 6 s</small>` : nothing}
      <label class="activity-toggle" title="Sample changes at the end of each batch without recording a trace">
        <input type="checkbox" role="switch" id="sampleActivity" .checked=${sampling} @change=${toggle}>
        <span>Activity</span>
      </label>
      <button type="button" class="panel-tool" data-expand="componentTab" aria-label="Open full Hierarchy" title="Open full Hierarchy"><svg class="ui-icon" aria-hidden="true" viewBox="0 0 24 24"><path d="M14 4h6v6 M20 4l-7 7 M4 14v6h6 M4 20l7-7"/></svg></button>
      <button type="button" class="panel-tool" data-hide="diagram" aria-label="Hide diagram panel" title="Hide diagram panel"><svg class="ui-icon" aria-hidden="true" viewBox="0 0 24 24"><path d="M6 6l12 12M18 6 6 18"/></svg></button>
    </div>
    ${fullSystem ? boardMap(board, focus, select) : html`<div class="map-space ${generic ? 'generic-map' : ''}" role="group" aria-label="Hardware blocks">
      <svg class="map-routes" aria-hidden="true" viewBox="0 0 500 260" preserveAspectRatio="none">
        ${generic ? svg`
          ${wire('M90 125H230 M90 135H230', 'input', snapshot)}
          ${wire('M270 125H410 M270 135H410', 'display', snapshot)}
        ` : svg`
          ${wire('M90 65H153L188 100H216L236 120 M90 73H149L184 108H210L230 128', leftTop, snapshot)}
          ${wire('M90 195H153L188 160H216L236 140 M90 187H149L184 152H210L230 132', leftBottom, snapshot)}
          ${wire('M410 65H347L312 100H284L264 120 M410 73H351L316 108H290L270 128', 'display', snapshot)}
          ${wire('M410 195H347L312 160H284L264 140 M410 187H351L316 152H290L270 132', auxiliary, snapshot)}
        `}
      </svg>
      ${node(leftTop)}${node(leftBottom)}${node(center)}${node('display')}${node(auxiliary)}
    </div>`}
    <div class="map-info">
      <div><strong>${title}</strong>
        ${focus ? html`<button type="button" class="panel-tool" style="display:inline-flex;vertical-align:middle" id="clearBlock" @click=${clear}
          aria-label="Clear selection" title="Clear selection">${icon('close')}</button>` : nothing}
        ${device && count != null ? html`
          <span class="device-total" title=${device.description}>${eventTotal(count, device.unit)}</span>
        ` : nothing}
        ${focus === 'floppy' && snapshot?.floppy.value != null ? html`
          <span class="drive-stats">${snapshot.floppy.sectorsRead} ${snapshot.floppy.sectorsRead === 1 ? 'sector' : 'sectors'} read · Read-only</span>
          ${fullSystem && snapshot.floppy.lastLba != null ? html`<span class="last-sector">LBA ${snapshot.floppy.lastLba}</span>` : nothing}
        ` : nothing}
        <p>${device && device.description !== note ? device.description + ' ' : ''}${note}</p>
      </div>
      <button id="exploreBlock" ?disabled=${!snapshot && sampling}
          @click=${explore} title="Explore this block in the schematic with the display in view">Explore ${icon('arrow')}</button>
    </div>`;
}

function memoryStrip(memory: MemoryActivity) {
  const label = memory.length ? `${hex(memory.start)} – ${hex(memory.start + memory.length - 1)}` : 'Waiting for display';
  return html`<div class="region-strip" data-block="memory">
    <div class="metric-label"><span>${memory.label}</span><b>${label}</b></div>
    <div class="region-cells" role="img" aria-label=${`${memory.screen ? 'Screen changes' : 'Bus accesses'} in ${memory.level.filter(v => v > 0).length} of ${memory.level.length} regions`}>
      ${Array.from(memory.level, (level, i) => {
        const [a, b] = memory.range(i);
        const action = !level ? '' : memory.screen ? ' · changed' : memory.writes[i] ? ' · write' : ' · read';
        return html`<i class=${memory.writes[i] ? 'region-write' : ''}
          title=${memory.length ? `${hex(a)} – ${hex(b)}${action}` : ''}
          style=${`--level:${level.toFixed(1)}`}></i>`;
      })}
    </div>
  </div>`;
}

export function activityPanel(snapshot: ActivitySnapshot, histories: History[], memory: MemoryActivity) {
  const legend = !memory.length ? nothing : memory.screen ? html`<span class="region-key">Changed bytes</span>`
    : html`<span class="region-key">Read</span><span class="region-key written">Write</span>`;
  return html`<div class="metrics-title">
    <h2>Recent activity</h2>
    <span title="Bars count batches with a changed value or an observed event. Each bar spans 125 ms of running time.">Sampled changes · 6 s</span>
    ${legend}
  </div>
  <div class="metrics-row">
    ${histories.map(history => {
      const reading = snapshot[history.source];
      return html`<div class="activity-plot" data-block=${history.source}>
        <div class="metric-label"><span title=${reading.label}>${reading.label}</span><b>${formatValue(reading)}</b></div>
        <svg viewBox="0 0 192 28" preserveAspectRatio="none" aria-hidden="true"><path d=${history.path()} /></svg>
      </div>`;
    })}
    ${memory.length ? memoryStrip(memory) : nothing}
  </div>`;
}

const galleryGroups = {
  all: { name: 'All', entries: demos.filter(d => RUNNER_ORDER.includes(d.runner)) },
  history: { name: 'Historic', entries: demos.filter(d => isHistorical(d.runner)) },
  rom: {
    name: 'Game ROMs',
    entries: demos.filter(d => isHistorical(d.runner) && historicalPanels[d.runner].media)
  }
};
export type GalleryGroup = keyof typeof galleryGroups;

function demoCard(demo: Demo) {
  const id = demo.runner;
  const date = isHistorical(id) ? instruments[id].year : undefined;
  const preview = isHistorical(id) && historicalPanels[id].video;
  return html`<a href=${viewLink(location.href, id, 'ioTab', 'speed' in demo ? demo.speed : DEFAULT_RUN_SPEED,
      { focus: demo.block, demo: demo.id })} data-demo=${demo.id}>
    <span>${boards[id].name} ${date ? html`<time>${date}</time>` : nothing} ${icon('arrow')}</span>
    ${preview ? html`<img src=${'./assets/processors/' + id + '/preview.png'} width="84" height="63"
      class=${id === 'pdp1' ? 'square' : ''} loading="lazy" alt="">` : nothing}
    <strong>${demo.title}</strong><p>${demo.note}</p>
  </a>`;
}

export function gallery(runner: Runner, active: Demo | undefined, filter: GalleryGroup,
    select: (next: GalleryGroup) => void) {
  return html`<div class="gallery-header"><h2>Hardware demos</h2>
    <form method="dialog"><button aria-label="Close demos">${icon('close')}</button></form></div>
    <p>Each demo starts a fresh simulation in this tab. Your current run will end.
      ${active ? html`<a href=${viewLink(location.href, runner, 'ioTab', DEFAULT_RUN_SPEED)}>Load the default ${boards[runner].name} program</a>` : nothing}
    </p>
    <div class="gallery-filter" role="group" aria-label="Filter demos">
      ${(Object.keys(galleryGroups) as GalleryGroup[]).map(key => html`<button
        aria-pressed=${String(filter === key)} @click=${() => select(key)}>
        ${galleryGroups[key].name} <small>${galleryGroups[key].entries.length}</small>
      </button>`)}
    </div>
    <div class="gallery-grid">${galleryGroups[filter].entries.map(demoCard)}</div>`;
}
