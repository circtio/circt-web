import { probe } from './probe';
import { html, type TemplateResult } from 'lit-html';
import { paintGameBoyLcd } from '../app/components/gameboy/lib/lcd';
import { buttonForKey, buttonForName } from '../app/components/gameboy/lib/controls';
import type { GameBoyCheckpoint } from '../app/components/gameboy/lib/board';
import type { Command, Sample } from './protocol';
import { hex } from './clocked';
import { dotControls, gameBoyLab } from './gameboy/view';

const scenes = [['level1', 'Level 1'], ['menu', 'Menu'], ['title', 'Title']] as const;
const arrows = { up: 0, left: -90, right: 90, down: 180 };

export class Handheld {
  private context?: CanvasRenderingContext2D;
  private image?: ImageData;
  private pressed = new Map<string, number>();
  private scene: GameBoyCheckpoint = 'level1';

  constructor(private send: (command: Command) => void, private inspect = false, private preset = '') {}

  private key(source: string, bit: number, down: boolean) {
    if (!bit || down === this.pressed.has(source)) return;
    if (down) this.pressed.set(source, bit);
    else this.pressed.delete(source);
    this.send({ type: 'key', source, bit, down });
  }

  keyboard(event: KeyboardEvent) {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    const bit = buttonForKey(event.code);
    const focused = document.activeElement;
    const pad = focused?.closest('.handheld');
    if (!bit || (!pad && !this.pressed.has(event.code))) return;
    if (event.key === 'Enter' && focused?.matches('button') && !this.pressed.has(event.code)) return;
    event.preventDefault();
    if (!event.repeat) this.key(event.code, bit, event.type === 'keydown');
  }

  release() {
    this.pressed.clear();
    this.send({ type: 'release' });
  }

  private button(name: string, label: string | TemplateResult) {
    const bit = buttonForName(name);
    const release = (e: PointerEvent) => this.key('pad' + e.pointerId, bit, false);
    return html`<button data-key=${name} data-bit=${bit} aria-label=${name}
      @pointerdown=${(e: PointerEvent) => {
        if (e.button !== 0) return;
        const button = e.currentTarget as HTMLButtonElement;
        button.focus({ preventScroll: true });
        button.setPointerCapture(e.pointerId);
        this.key('pad' + e.pointerId, bit, true);
      }}
      @lostpointercapture=${release} @pointerup=${release} @pointercancel=${release}
      @click=${(e: MouseEvent) => {
        if (e.detail === 0) {
          this.key('tap', bit, true);
          this.key('tap', bit, false);
        }
      }}>${label}</button>`;
  }

  loadScene(name: GameBoyCheckpoint) {
    if (this.preset) return;
    this.scene = name;
    this.pressed.clear();
    this.send({ type: 'reset', scene: name });
  }

  view(sample: Sample, cutaway = false) {
    if (this.preset) return gameBoyLab(sample, this.send, this.preset, this.inspect);
    return html`<div class="game">
      <div class="scenes choices" role="group" aria-label="Load a checkpoint">
        ${scenes.map(([name, label]) => html`
          <button aria-pressed=${String(this.scene === name)} @click=${() => this.loadScene(name)}>${label}</button>`)}
      </div>
      <div class="handheld">
        <div class="screen"><canvas width="160" height="144" tabindex="0"
          aria-label="Game Boy display. Use the arrow keys, Z and X, Shift and Enter."></canvas></div>
        <div class="pad">
          <div class="dpad">${Object.entries(arrows).map(([key, angle]) => this.button(key, html`
            <svg viewBox="0 0 16 16" width="16" height="16" fill="currentColor" aria-hidden="true">
              <path d="M8 2 15 13H1Z" transform=${'rotate(' + angle + ' 8 8)'}></path>
            </svg>`))}</div>
          <div class="menu-buttons">${this.button('select', 'Select')}${this.button('start', 'Start')}</div>
          <div class="ab">${this.button('b', 'B')}${this.button('a', 'A')}</div>
        </div>
      </div>
      ${cutaway ? null : html`<div class="game-info"><span>PC ${probe('debug_pc', html`<b data-pin="pc"></b>`, this.inspect)}</span><span>Frame <b data-pin="frame"></b></span></div>`}
      ${this.inspect ? dotControls(this.send) : null}
    </div>`;
  }

  paint(root: HTMLElement, sample: Sample) {
    if (!sample.pixels) return;
    const canvas = root.querySelector('canvas');
    if (!canvas) return;
    if (this.context?.canvas !== canvas || !this.image) {
      const ctx = canvas.getContext('2d', { alpha: false });
      if (!ctx) throw new Error('This browser could not create the display');
      this.context = ctx;
      this.image = ctx.createImageData(160, 144);
    }
    paintGameBoyLcd(sample.pixels, this.image.data);
    this.context.putImageData(this.image, 0, 0);
    if (this.preset) return;
    if (root.dataset.view !== 'cutaway') {
      root.querySelector('[data-pin=pc]')!.textContent = hex(sample.pins.pc, 4);
      root.querySelector('[data-pin=frame]')!.textContent = String(sample.pins.frame);
    }
    if (Number(canvas.dataset.buttons) !== sample.pins.buttons) {
      canvas.dataset.buttons = String(sample.pins.buttons);
      for (const el of root.querySelectorAll<HTMLElement>('[data-bit]')) {
        el.toggleAttribute('data-held', !!(sample.pins.buttons & Number(el.dataset.bit)));
      }
    }
  }
}
