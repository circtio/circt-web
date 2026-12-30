import { html, nothing, render } from 'lit';
import type { RuntimeContext } from '../../../types/runtime';
import type { ControllerRegistry } from '../../../types/services';
import type { AppState } from '../../../types/state';
import { speakerOutput } from '../../apple2/services/audio_runtime_service';

const soundStyle = `
  #systemSound {
    container: speaker / inline-size;
    min-height: 74px;
    --panel-icon: url("data:image/svg+xml,%3Csvg viewBox='0 0 24 24' fill='none' stroke='black' stroke-width='1.7' xmlns='http://www.w3.org/2000/svg'%3E%3Cpath d='M2 9h4l5-4v14l-5-4H2z M15 8q4 4 0 8 M18 5q7 7 0 14'/%3E%3C/svg%3E");
  }
  #systemSound header { flex-wrap: nowrap; }
  #systemSound header span {
    color: var(--muted); font-size: 11.5px; white-space: nowrap;
    overflow: hidden; text-overflow: ellipsis;
  }
  .sound-controls, .sound-monitor {
    display: grid; grid-template-columns: auto minmax(54px,1.6fr) 4ch minmax(106px,1fr);
    align-items: center; gap: 10px; padding: 4px 12px;
    color: var(--text); font: 450 11.5px/1.35 var(--mono);
  }
  .sound-controls label {
    display: flex; align-items: center; gap: 6px; white-space: nowrap;
    padding: 4px 7px; min-height: 26px; color: var(--text);
    cursor: pointer; border: 1px solid var(--border); border-radius: 6px;
    font: 500 12px/1.35 var(--ui);
  }
  .sound-controls label:has(:checked) { color: var(--live); background: var(--bg-0); }
  .sound-controls label:hover { border-color: var(--accent); }
  .sound-controls input[type=range] {
    min-height: 26px; cursor: pointer; padding: 0; border: 0;
    accent-color: var(--primary); background: transparent;
  }
  .sound-controls output { text-align: right; }
  .sound-controls small { font-size: 11px; color: var(--muted); }
  .speaker-level { display: flex; align-items: center; gap: 6px; white-space: nowrap; }
  .sound-meter {
    display: block; min-width: 0; flex: 1; height: 9px;
    background: linear-gradient(to right, var(--live) var(--peak), var(--line) var(--peak));
    mask: repeating-linear-gradient(to right, black 0 4px, transparent 4px 6px);
  }
  .sound-monitor {
    min-height: 34px; grid-template-columns: auto 6ch 1fr auto 6ch 1fr;
    gap: 7px; text-align: right;
  }
  .sound-monitor span { color: var(--muted); }
  @container speaker (max-width: 400px) {
    .sound-controls, .sound-monitor { padding-inline: 8px; gap: 6px; }
    .sound-controls { grid-template-columns: auto minmax(44px,1.8fr) 4ch minmax(32px,1fr); }
    .sound-controls small { display: none; }
  }
`;

function meter(name: string, level: number, description: string) {
  const percent = Math.round(level * 100);
  return html`<span class="sound-meter" role="meter" aria-label=${name}
    aria-valuemin="0" aria-valuemax="100" aria-valuenow=${percent} aria-valuetext=${description}
    title=${description} style=${'--peak:' + percent + '%'}></span>`;
}

interface AudioPins {
  has_signal(name: string): boolean;
  peek(name: string): number;
}

export function soundSource(id: string, sim?: Pick<AudioPins, 'has_signal'>) {
  if (id === 'ao486') return 'PC speaker';
  if (id === 'apple2') return 'Apple II speaker';
  if (id === 'gameboy' && sim?.has_signal('audio_l') && sim.has_signal('audio_r')) return 'Stereo pin monitor';
}

export function stereoSample(pin: number) {
  const value = (pin << 16) >> 16;
  return { value, magnitude: Math.abs(value) / 32768 };
}

export class SoundPanel {
  private readonly host = document.getElementById('systemSound')!;
  private readonly toggle = document.getElementById('toggleSound') as HTMLInputElement;
  private readonly original = this.toggle.closest('label')!;
  private readonly style = document.createElement('style');
  private source?: ReturnType<typeof soundSource>;
  private sim?: AudioPins;

  constructor(private runtime: RuntimeContext, private state: AppState, private app: ControllerRegistry) {
    this.style.textContent = soundStyle;
    document.head.append(this.style);
    this.host.setAttribute('aria-label', 'Sound');
    // Retain the input used by the I/O bindings, terminal and state sync.
    this.toggle.setAttribute('aria-label', 'Enable speaker audio');
    this.original.remove();
    this.draw();
  }

  get supported() { return !!this.sim && !!this.source && this.runtime.sim === this.sim; }

  loaded(id: string) {
    this.sim = this.runtime.sim as AudioPins;
    this.source = soundSource(id, this.sim);
    if (this.state.apple2.soundEnabled) this.app.apple2.updateSpeakerAudio(0, 0);
    this.toggle.disabled = !this.supported || this.source === 'Stereo pin monitor';
    this.sync();
  }

  sync() {
    if (!this.supported || this.host.hidden || document.hidden || this.state.activeTab !== 'ioTab') return;
    this.draw();
  }

  private draw() {
    const io = this.state.apple2;
    const output = speakerOutput(io);
    const monitor = this.source === 'Stereo pin monitor';
    this.toggle.checked = io.soundEnabled;
    const peak = !monitor && io.soundEnabled && this.state.running ? output.peak() : 0;
    const count = io.lastSpeakerToggles;
    const edges = count.toLocaleString('en-US') + (count === 1 ? ' edge' : ' edges');
    const volume = (e: Event) => {
      output.percent = (e.currentTarget as HTMLInputElement).valueAsNumber;
      this.sync();
    };
    const hide = () => this.host.dispatchEvent(new CustomEvent('hide-panel', {
      bubbles: true, composed: true, detail: 'sound'
    }));
    const detail = monitor ? 'Signed 16-bit samples from audio_l and audio_r. Monitoring only.'
      : 'Mono playback estimated from speaker transitions per simulation batch.';
    render(html`<header class="panel-heading"><h2>Sound</h2><span title=${detail}>${this.source}</span>
      <button class="panel-tool" type="button" aria-label="Hide Sound" title="Hide Sound" @click=${hide}>
        <svg class="ui-icon" aria-hidden="true" viewBox="0 0 24 24"><path d="M6 6l12 12M18 6 6 18"/></svg>
      </button>
    </header>
    <div class="sound-controls" ?hidden=${monitor}>
      <label>${this.toggle} Sound ${io.soundEnabled ? 'on' : 'off'}</label>
      <input type="range" aria-label="Speaker volume" min="0" max="100" step="1"
        .value=${String(output.percent)} @input=${volume}>
      <output>${output.percent}%</output>
      <span class="speaker-level">
        ${meter('Speaker output peak', peak, Math.round(100 * peak) + '% of maximum output')}
        <small title="Speaker transitions in the latest clock batch">${edges}</small>
      </span>
    </div>
    ${monitor ? html`<div class="sound-monitor">
      ${['L', 'R'].map(channel => {
        const pin = 'audio_' + channel.toLowerCase();
        const { value, magnitude } = stereoSample(this.sim!.peek(pin));
        return html`<span>${channel}</span><b>${value}</b>${meter(pin, magnitude, pin + ' = ' + value)}`;
      })}
    </div>` : nothing}`, this.host);
  }

  dispose() {
    this.sim = undefined;
    this.style.remove();
    render(nothing, this.host);
    this.toggle.removeAttribute('aria-label');
    this.original.prepend(this.toggle);
    this.host.append(this.original);
  }
}
