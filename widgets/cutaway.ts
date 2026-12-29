import { html, type TemplateResult } from 'lit-html';
import type { Command, Sample } from './protocol';
import { icon } from './icons';
import { hex } from './clocked';
import { assembly } from './cutaway_art';

// One widget per browsing context. Assembling the diagram leaves the same
// canvas, keyboard focus, clock and cartridge state intact.
let assembled = false;
const link = (slug: string) => new URL('../../blog/' + slug + '/', location.href).href;

export function cutaway(sample: Sample, game: TemplateResult, playing: boolean,
    toggle: () => void, send: (command: Command) => void, redraw: () => void) {
  const { pins } = sample;
  return html`<article class="cutaway" ?data-assembled=${assembled}>
    <h1>Game Boy</h1>
    <div class="exploded">
      ${assembly}
      ${game}
      <div class="annotations">
        <a class="plate-lcd" target="_top" href=${link('game-boy-lcd')}>LCD <span>160 × 144</span></a>
        <a class="plate-cpu" target="_top" href=${link('game-boy-cpu')}>SM83 <span>PC ${hex(pins.pc,4)}</span></a>
        <a class="plate-ram" target="_top" href=${link('game-boy-lcd')}>Video RAM <span>8 KiB</span></a>
      </div>
    </div>
    <div class="cutaway-rail">
      <button class="run" data-action="run" @click=${toggle}>${icon(playing ? 'pause' : 'play')}${playing ? 'Pause' : 'Play'}</button>
      <button data-action="step" title="Advance one LCD frame" aria-label="Advance one frame" @click=${() => send({ type: 'step' })}>${icon('step')}</button>
      <button data-action="reset" title="Restore checkpoint" aria-label="Reset" @click=${() => send({ type: 'reset' })}>${icon('reset')}</button>
      <span class="count">Frame <output data-pin="frame">${pins.frame}</output></span>
      <button data-action="layers" aria-pressed=${String(assembled)} @click=${() => {
        assembled = !assembled;
        redraw();
      }}>
        <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round">
          <path d="m2 7 10-5 10 5-10 5zM2 12l10 5 10-5M2 17l10 5 10-5"/>
        </svg><span>${assembled ? 'Separate' : 'Assemble'}</span>
      </button>
    </div>
    <div class="pin-rail">
      <span>PC <b data-pin="pc">${hex(pins.pc,4)}</b></span><span>IR <b>${hex(pins.debug_ir)}</b></span>
      <span>A <b>${hex(pins.debug_acc)}</b></span>
      <a href=${link('game-boy-joypad')} target="_top">JOYP <b>${hex(pins.joystick)}</b></a>
    </div>
  </article>`;
}
