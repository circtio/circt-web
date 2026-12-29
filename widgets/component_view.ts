import { html, nothing } from 'lit-html';
import { operations, situations, type Component } from './components';
import type { Command, Sample } from './protocol';
import { hex } from './clocked';

export function componentView(demo: Component, { pins: p, ticks }: Sample, send: (command: Command) => void) {
  const drive = (name: string, value: number) => send({ type: 'control', name, value });
  const field = (pin: string, text: string) => html`<label>${text}
    <input type="number" inputmode="numeric" data-input=${pin} min="0" max="255" .value=${String(p[pin])}
      @change=${(e: Event) => {
        const el = e.currentTarget as HTMLInputElement;
        if (el.validity.valid && el.value) drive(pin, el.valueAsNumber);
        else el.value = String(p[pin]);
      }}></label>`;
  const bit = (pin: string, text: string) => html`<button aria-pressed=${String(!!p[pin])}
    data-input=${pin} @click=${() => drive(pin, 1 - p[pin])}>${text} <b>${p[pin]}</b></button>`;
  const flag = (pin: string, label: string) => html`<span data-lit=${p[pin]}>${label} <b data-pin=${pin}>${p[pin]}</b></span>`;
  const word = (pin: string, label: string) => html`<div class="byte-readout">
    <div>${label} <output data-pin=${pin}>${p[pin]}</output> · ${hex(p[pin])}</div>
    <div class="binary" role="img" aria-label=${'Binary ' + p[pin].toString(2).padStart(8,'0')}>
      ${[7,6,5,4,3,2,1,0].map(n => html`<b aria-hidden="true" data-lit=${p[pin] >> n & 1}>${p[pin] >> n & 1}</b>`)}
    </div>
  </div>`;

  if (demo === 'pipeline') {
    const source = ['Register file', 'EX/MEM', 'MEM/WB'][p.forward_a];
    return html`<section class="component-unit">
      <div class="component-input" role="group" aria-label="Hazard scenario">
        ${situations.map((s,i) => html`<button aria-pressed=${String(p.example === i)}
          @click=${() => drive('example',i)}>${s}</button>`)}
      </div>
      <div class="pipe-units">
        <span data-lit=${p.flush_if_id}>IF<b>${p.flush_if_id ? 'flush' : p.stall ? 'hold' : 'fetch'}</b></span>
        <span data-lit=${p.flush_id_ex}>ID<b>${p.flush_id_ex ? 'bubble' : 'x' + p.id_rs1_addr}</b></span>
        <span data-lit=${p.ex_mem_read}>EX<b>${p.ex_mem_read ? 'load' : 'x' + p.ex_rs1_addr}</b></span>
        <span data-lit=${Number(p.forward_a === 1)}>MEM<b>${p.mem_reg_write ? 'x' + p.mem_rd_addr : '—'}</b></span>
        <span data-lit=${Number(p.forward_a === 2)}>WB<b>${p.wb_reg_write ? 'x' + p.wb_rd_addr : '—'}</b></span>
      </div>
      <div class="flags">${flag('forward_a','Forward A')}${flag('stall','Stall')}
        ${flag('flush_if_id','Flush IF/ID')}${flag('flush_id_ex','Flush ID/EX')}</div>
      <p>${p.branch_taken ? 'A redirect discards both younger instructions.' :
        p.stall ? 'Hold fetch and decode for one cycle while the load finishes.' :
        p.example === 4 ? 'Writes to x0 cause neither a stall nor a bypass.' :
        source + ' supplies operand A. Both sources are checked in parallel.'}</p>
    </section>`;
  }

  if (demo === 'alu') return html`<section class="component-unit">
    <div class="component-input">${field('a','A')}
      <label>Operation
        <select data-input="op" .value=${String(p.op)} @change=${(e: Event) =>
          drive('op', Number((e.currentTarget as HTMLSelectElement).value))}>
          ${operations.map((o,i) => html`<option value=${i} ?selected=${p.op === i}>${o}</option>`)}
        </select>
      </label>${field('b','B')}${bit('cin','Carry in')}
    </div>
    ${word('result','Result')}
    <div class="flags">${flag('cout','Carry')}${flag('overflow','Overflow')}${flag('negative','Sign')}${flag('zero','Zero')}</div>
    <p>Signed byte <b>${p.result > 127 ? p.result - 256 : p.result}</b> · Unsigned byte <b>${p.result}</b></p>
  </section>`;

  const ram = demo === 'ram';
  return html`<section class="component-unit">
    <div class="component-input">
      ${ram ? field('addr','Address') : nothing}
      ${field(ram ? 'din' : 'd', 'Data in')}${ram ? bit('we','Write') : html`${bit('en','Enable')}${bit('rst','Reset pin')}`}
    </div>
    ${ram ? word('dout','RAM[' + hex(p.addr) + ']') : word('q','Q')}
    <p>Clock ${ticks} · ${ram ? (p.we ? 'Step to write the input byte.' : 'Change the address to read immediately.') :
      p.rst ? 'Reset asserted. Release the reset pin before loading data.' :
      p.en ? 'Step to capture D in Q.' : 'Q holds its value across clock edges.'}</p>
  </section>`;
}
