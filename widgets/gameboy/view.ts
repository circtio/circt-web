import { html } from 'lit-html';
import { hex } from '../clocked';
import { probe } from '../probe';
import type { Command, Sample } from '../protocol';

type Send = (command: Command) => void;
const buttons = ['Right', 'Left', 'Up', 'Down', 'A', 'B', 'Select', 'Start'];
const modes = ['HBlank', 'VBlank', 'OAM search', 'Transfer'];
const jump = (send: Send, name: string, value: number, label: string) => html`
  <button type="button" @click=${() => send({ type: 'control', name, value })}>${label}</button>`;

export function dotControls(send: Send, stop = false) {
  return html`<div class="gb-controls" role="group" aria-label="Advance the board clock">
    ${jump(send, 'dots', 1, '+1 dot')}
    ${jump(send, 'dots', 4, '+4 dots')}
    ${stop ? jump(send, 'dots', 128, '+128 dots') : jump(send, 'dots', 456, '+456 dots')}
  </div>`;
}

function fetchView(p: Sample['pins'], send: Send, inspect: boolean) {
  const cartridge = p.ext_bus_addr | (p.ext_bus_a15 << 15);
  return html`
    <ol class="gb-phases" aria-label="Current T state">
      ${[1, 2, 3, 4].map(t => html`<li aria-current=${p.debug_t_state === t ? 'step' : 'false'}>T${t}</li>`)}
    </ol>
    <dl class="gb-values">
      <div><dt>PC</dt><dd data-pin="pc">${probe('debug_pc', html`${hex(p.pc, 4)}`, inspect)}</dd></div>
      <div><dt>IR</dt><dd data-pin="debug_ir">${probe('debug_ir', html`${hex(p.debug_ir)}`, inspect)}</dd></div>
      <div><dt>HL</dt><dd data-gb="hl">${hex((p.debug_h << 8) | p.debug_l, 4)}</dd></div>
      <div><dt>Cycle</dt><dd>${probe('debug_m_cycle', html`M${p.debug_m_cycle}`, inspect)}</dd></div>
    </dl>
    <div class="gb-bus"><span>Boot ROM pins</span><b>${hex(p.boot_rom_addr)} → ${hex(p.boot_rom_do)}</b></div>
    <div class="gb-bus"><span>Cartridge read</span><b data-gb="cart">${p.cart_rd
      ? hex(cartridge, 4) + ' → ' + hex(p.cart_do) : 'Idle'}</b></div>
    <div class="gb-controls" role="group" aria-label="Replay the boot program">
      ${jump(send, 'seek', 0, 'Reset vector')}
      ${jump(send, 'seek', 2, 'Latch IR')}
      ${jump(send, 'seek', 12, 'Load HL')}
      ${jump(send, 'seek', 569, 'Read cartridge')}
    </div>`;
}

function stopView(p: Sample['pins'], send: Send, inspect: boolean) {
  const state = !p.debug_clken ? 'Clock gated' : p.debug_halt_n ? 'Running' : 'Halted';
  return html`
    <dl class="gb-values">
      <div><dt>PC</dt><dd data-pin="pc">${probe('debug_pc', html`${hex(p.pc, 4)}`, inspect)}</dd></div>
      <div><dt>A</dt><dd data-pin="debug_acc">${probe('debug_acc', html`${hex(p.debug_acc)}`, inspect)}</dd></div>
      <div><dt>CPU enable</dt><dd data-pin="debug_clken">${probe('debug_clken', html`${p.debug_clken}`, inspect)}</dd></div>
      <div><dt>State</dt><dd data-gb="state">${state}</dd></div>
    </dl>
    <div class="gb-bus"><span>Joystick input</span>
      <b data-pin="joystick">${p.joystick.toString(2).padStart(8, '0')} · ${hex(p.joystick)}</b>
    </div>
    <div class="gb-switches" role="group" aria-label="Hold switches low until released">
      ${buttons.map((name, bit) => html`<button type="button"
        aria-label=${'Hold ' + name} aria-pressed=${String(!!(p.buttons & (1 << bit)))}
        @click=${() => send({ type: 'control', name: 'switches', value: p.buttons ^ (1 << bit) })}>
        ${name} <b>${(p.joystick >> bit) & 1}</b>
      </button>`)}
    </div>
    <div class="gb-controls">
      ${jump(send, 'switches', 0, 'Release all')}
      ${jump(send, 'wake', 1, 'Replay with Right')}
    </div>`;
}

function lcdView({ pins: p, pixels }: Sample, send: Send, inspect: boolean) {
  const valid = p.lcd_ce && p.lcd_clkena;
  const options = (label: string, name: string, selected: number, values: number[]) => html`
    <div class="gb-controls" role="group" aria-label=${label}>
      <span>${label}</span>
      ${values.map(value => html`
        <button type="button" aria-pressed=${String(value === selected)}
          @click=${() => send({ type: 'control', name, value })}>${hex(value)}</button>`)}
    </div>`;
  return html`
    <div class="gb-display">
      <canvas width="160" height="144" aria-label="Game Boy framebuffer from the stripe test"></canvas>
      <div>
        <div class="gb-bus"><span>Frame</span><b data-pin="frame">${p.frame}</b></div>
        <div class="gb-bus"><span>Line LY</span><b data-pin="ly">${p.ly}</b></div>
        <div class="gb-bus"><span>Mode</span><b>${probe('lcd_mode', html`${p.lcd_on ? p.lcd_mode + ' · ' + modes[p.lcd_mode] : 'LCD off'}`, inspect)}</b></div>
        <div class="gb-bus"><span>LCD output</span><b>${probe('lcd_data_gb', html`<span data-gb="shade">${valid ? 'Shade ' + p.lcd_data_gb : 'Idle'}</span>`, inspect)}</b></div>
        <div class="gb-zoom">Framebuffer · first eight pixels</div>
        <ol class="gb-pixels" aria-label="Shade at columns zero through seven of row zero">
          ${Array.from(pixels!.subarray(0, 8), shade => html`<li data-shade=${shade}>${shade}</li>`)}
        </ol>
      </div>
    </div>
    ${options('Tile', 'tile', p.tileByte, [0x55, 0xaa, 0, 0xff])}
    ${options('Palette', 'palette', p.bgpByte, [0xe6, 0xe4, 0x1b])}
    <div class="gb-controls" role="group" aria-label="Replay LCD scanout">
      ${jump(send, 'seek', 537, 'Before first pixel')}
      ${jump(send, 'seek', 538, 'First pixel')}
      ${jump(send, 'seek', 545, 'Eight pixels')}
      ${jump(send, 'seek', 70224, 'Full frame')}
    </div>`;
}

export function gameBoyLab(sample: Sample, send: Send, preset: string, inspect = false) {
  const stop = preset === 'stop', lcd = preset === 'stripes';
  return html`<div class="game gb-lab">
    <div class="gb-bus gb-head">
      <strong>${stop ? 'STOP wake-up' : lcd ? 'LCD scanout' : 'SM83 fetch'}</strong>
      <b data-gb="dot">Dot ${sample.ticks.toLocaleString('en-US')}</b>
    </div>
    ${stop ? stopView(sample.pins, send, inspect) : lcd ? lcdView(sample, send, inspect) : fetchView(sample.pins, send, inspect)}
    ${dotControls(send, stop)}
  </div>`;
}
