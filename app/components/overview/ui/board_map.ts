import { html, nothing, svg } from 'lit';
import { eventTotal, systemComponents, type SystemComponentId } from '../../ao486/system_activity';
import type { MapTarget } from '../lib/catalog';
import type { BoardHistory } from '../lib/history';

const totals = new Intl.NumberFormat('en-US');

// CPU → cache → DDR along the top. The other rows branch from the shared
// I/O bus. Each tap lights only for activity at that particular device.
export function boardMap(board: BoardHistory | undefined, focus: MapTarget | undefined, select: (id: SystemComponentId) => void) {
  const activity = board?.activity;
  function tap(id: SystemComponentId, path: string) {
    return svg`<g data-block=${id}>
      <path class="map-wire" d=${path}></path>
      <path class="map-pulse" style=${`opacity:${(activity?.[id].level || 0).toFixed(1)}`} d=${path}></path>
    </g>`;
  }
  return html`<div class="map-space board-space" role="group" aria-label="AO486 system components">
    <div class="board-grid">
      <svg class="map-routes" aria-hidden="true" viewBox="0 0 600 600" preserveAspectRatio="none">
        ${tap('cache', 'M100 50H300')}${tap('ddr', 'M300 50H500')}${tap('iobus', 'M100 50V150')}
        <path class="map-wire" d="M100 150H0V500 M0 200H500 M0 300H500 M0 400H500 M0 500H500 M100 150H500"></path>
        ${systemComponents.slice(4).map(({ id }, i) => {
          const x = 100 + (i + 4) % 3 * 200, y = Math.floor((i + 4) / 3) * 100;
          return tap(id, y === 100 ? `M${x - 200} 150H${x}` : `M${x} ${y}v50`);
        })}
      </svg>
      ${systemComponents.map(({ id, label, description, unit }) => {
        const reading = activity?.[id];
        const count = reading?.value;
        const level = reading?.level ?? 0;
        const text = count == null ? '—' : count === 0 ? 'Idle' : totals.format(count);
        const summary = count == null ? label : `${label} · ${eventTotal(count, unit)}`;
        return html`<button class="map-node device" data-block=${id} data-count=${count ?? nothing}
            aria-pressed=${String(id === focus)} aria-label=${summary} @click=${() => select(id)}
            style=${`--level:${level.toFixed(1)}`} title=${`${summary}\n${description}`}>
          <strong>${label}</strong><i class="map-light"></i>
          <span>${text}</span>
          <svg class="device-history" viewBox="0 0 192 28" preserveAspectRatio="none" aria-hidden="true">
            <path d=${board?.path(id) ?? ''}></path>
          </svg>
        </button>`;
      })}
    </div>
  </div>`;
}
