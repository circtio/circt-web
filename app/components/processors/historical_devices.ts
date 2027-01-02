import { html, nothing } from 'lit';
import { displayDigits, sampleRate, serialOutput } from './historical_output';

export interface PanelPins {
  peek(name: string): number;
  panelGeneration?: number;
  retroPanel?: Uint8Array;
  localMedia?: boolean;
}

export const count = (n: number) => n.toLocaleString('en-US');
const octal = (n: number, digits: number) => n.toString(8).padStart(digits, '0');
const hex = (n: number, digits: number) => n.toString(16).padStart(digits, '0').toUpperCase();

export function pulsePanel(p: PanelPins, bytes: Uint8Array) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return html`
    <div class="agc-panel">
      <div class="agc-registers">
        ${[['S', 's', 4], ['Rope address', 'rope_addr', 6], ['Rope word', 'rope_word', 6]].map(([label, pin, width]) =>
          html`<div>${label}<strong>${octal(p.peek(String(pin)), Number(width))}</strong></div>`)}
      </div>
      <div class="agc-timing" aria-label="Time pulses">${Array.from({ length: 12 }, (_, n) => html`
        <span class=${(p.peek('phase') & (1 << n)) ? 'lit' : ''}>${String(n + 1).padStart(2, '0')}</span>`)}
      </div>
      <table aria-label="Recent pulse edges, octal">
        <thead><tr><th>Pulse</th><th>S</th><th>Lines</th><th>Channel</th></tr></thead>
        <tbody>${Array.from({ length: 8 }, (_, n) => {
          const i = bytes.length - 8 * (n + 1);
          const phase = view.getUint16(i, true);
          return html`<tr>
            <td>${phase ? 'T' + String(32 - Math.clz32(phase)).padStart(2, '0') : '—'}</td>
            ${[2, 4, 6].map(j => html`<td>${phase ? octal(view.getUint16(i + j, true), j === 2 ? 4 : 6) : '—'}</td>`)}
          </tr>`;
        })}</tbody>
      </table>
      <small>Latest pulse first · octal data · 50 MHz gate clock</small>
    </div>`;
}

export function vectors(p: PanelPins, bytes: Uint8Array) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
  const written = p.peek('writes');
  return html`<div class="cray-chart">
    <div><span>V1 · Input</span><span>V2 · V1 + V1</span></div>
    <div class="cray-lanes" role="list" aria-label="Vector elements and doubled values">${Array.from({ length: 64 }, (_, i) => {
      const input = view.getUint16(2 * i, true);
      const output = view.getUint16(128 + 2 * i, true);
      const label = i + ' · ' + input + ' → ' + (i < written ? output : '…');
      return html`<div role="listitem" aria-label=${label} title=${label}>
        <span style=${'height:' + output / 5.14 + '%'}></span>
        <i style=${'height:' + input / 5.14 + '%'}></i>
      </div>`;
    })}</div>
    <div class="cray-axis"><span>0</span><span>16</span><span>32</span><span>48</span><span>63</span></div>
    <div>${written} / 64 stored <strong>Σ ${count(p.peek('sum'))}</strong></div>
  </div>`;
}

export function fibonacci(p: PanelPins, bytes: Uint8Array) {
  return html`<div class="nibble-view">
    <div><strong>4002 RAM</strong><span>4 bits per term</span></div>
    <div class="nibbles">${Array.from({ length: 16 }, (_, i) => {
      const valid = i < p.peek('stored');
      return html`<div class=${valid ? 'written' : ''}>
        <small>${hex(i, 1)}</small><strong>${valid ? bytes[2 * i] : '·'}</strong>
        <span>${valid ? bytes[2 * i].toString(2).padStart(4, '0') : '····'}</span>
        ${valid && bytes[2*i + 1] ? html`<b title="Carry out">+16</b>` : nothing}
      </div>`;
    })}</div>
    <small>Each term keeps the low four bits. <b>+16</b> marks a carry.</small>
  </div>`;
}

export function teleprinter(p: PanelPins, bytes: Uint8Array) {
  const text = serialOutput(bytes, p.peek('chars'));
  return html`<div class="teletype">
    <div><span>DL11 · TX</span><span>${p.peek('go') ? 'TRANSMIT' : p.peek('status') ? 'HALT' : 'READY'}</span></div>
    <pre aria-label="Rule 90 serial output">${text || '▍'}</pre>
  </div>`;
}

export function scope(p: PanelPins, play: () => void) {
  const samples = p.peek('samples');
  return html`<div class="fm-scope">
    <div><span>L · ${count(p.peek('peak'))}</span>
      <span>${samples ? p.peek('gate') ? 'Key on' : 'Released' : 'Idle'}</span>
      <span>R · ${count(p.peek('peak_right'))}</span></div>
    <div class="scope-grid"><canvas width="1024" height="384" aria-label="Left and right signed samples"></canvas></div>
    <div class="scope-axis"><span>0</span><span>73</span><span>146</span><span>220</span><span>293 ms</span></div>
    <div><small>${count(Math.round(sampleRate))} Hz · stereo · 16 bit</small>
      <button type="button" ?disabled=${!samples} @click=${play}>▶ Play tone</button>
    </div>
  </div>`;
}

export const keypad = [
  [['xʸ', 0o06], ['log', 0o04], ['ln', 0o03], ['eˣ', 0o02], ['CLR', 0]],
  [['√x', 0o56], ['arc', 0o54], ['sin', 0o53], ['cos', 0o52], ['tan', 0o50]],
  [['1/x', 0o16], ['x⇄y', 0o14], ['R↓', 0o13], ['STO', 0o12], ['RCL', 0o10]],
  [['ENTER ↑', 0o76], ['CHS', 0o73], ['EEX', 0o72], ['CLx', 0o70]],
  [['−', 0o66], ['7', 0o64], ['8', 0o63], ['9', 0o62]],
  [['+', 0o26], ['4', 0o24], ['5', 0o23], ['6', 0o22]],
  [['×', 0o36], ['1', 0o34], ['2', 0o33], ['3', 0o32]],
  [['÷', 0o46], ['0', 0o44], ['.', 0o43], ['π', 0o42]]
] as const;

export function calculator(p: PanelPins, bytes: Uint8Array, send: (word: number) => void) {
  const digits = p.peek('cycles') ? displayDigits(bytes).join('').trim() : '';
  const tape = ['3', 'Enter', '×', '4', 'Enter', '×', '+', '√'];
  return html`<div class="calculator">
    <div class="calc-body" tabindex="0" role="group" aria-label="HP-35 keys and display">
      <div class="calc-label"><span>HP–35</span><span>${p.peek('flags') & 1024 ? 'ARC' : 'RPN'}</span></div>
      <output aria-label="Calculator display">${p.peek('error') ? 'Error' : digits || '0.'}</output>
      ${keypad.map((row, i) => html`<div class=${'calc-row row-' + i}>${row.map(([label, code]) =>
        html`<button data-keycode=${code} class=${p.peek('keys') && code === p.peek('key') ? 'recent' : ''}
          @click=${() => send(code + 1)}>${label}</button>`)}</div>`)}
    </div>
    ${p.peek('manual') ? html`<small>Manual input · Reset replays the demo</small>` :
      html`<div class="calc-tape">${tape.map((key, i) => html`<span class=${i < p.peek('keys') ? 'lit' : ''}>${key}</span>`)}</div>`}
  </div>`;
}

const commands = [['Stop', 16], ['Run', 17], ['Step', 18], ['Reset', 24], ['Turbo', 28],
  ['Examine', 20], ['Next', 21], ['Deposit', 22], ['Dep next', 23]] as const;

export function frontPanel(p: PanelPins, bytes: Uint8Array, switches: number, send: (word: number) => void) {
  const lights = (n: number, value: number) => Array.from({ length: n }, (_, i) => html`
    <i class=${value & (1 << (n - 1 - i)) ? 'lit' : ''}></i>`);
  const stopped = p.peek('stopped');
  const text = serialOutput(bytes, p.peek('chars')).trimEnd().split('\n').slice(-5).join('\n');
  return html`<div class="altair" data-stopped=${stopped}>
    <div class="altair-top">
      <div>
        <label>Address ${hex(p.peek('address'), 4)}</label>
        <div class="lamps">${lights(16, p.peek('address'))}</div>
        <label>Data ${hex(p.peek('data'), 2)} · OUT FF ${hex(p.peek('lamps'), 2)}</label>
        <div class="lamps">${lights(8, p.peek('data'))}${lights(8, p.peek('lamps'))}</div>
        <small>${stopped ? 'WAIT' : 'RUN'} ${p.peek('turbo') ? '· TURBO' : ''} · STATUS ${hex(p.peek('state'), 4)}</small>
      </div>
      <pre aria-label="88-2SIO output">${text || '▍'}</pre>
    </div>
    <div class="switch-heading"><span>Sense · A15–A8</span><span>A7–A0</span></div>
    <div class="alt-switch">${Array.from({ length: 16 }, (_, i) => {
      const mask = 1 << (15 - i);
      return html`<button aria-label=${'A' + (15 - i)} aria-pressed=${String(!!(switches & mask))}
        @click=${() => send(switches ^ mask)}><i></i>${15 - i}</button>`;
    })}</div>
    <div class="alt-commands">${commands.map(([label, bit]) => html`<button
      ?disabled=${bit === 16 ? !!stopped : (bit !== 24 && bit !== 28 && !stopped)}
      @click=${() => send(switches | (1 << bit))}>${label}</button>`)}</div>
    <small>Stop before examining RAM. Deposit writes A7–A0 at the selected address.</small>
  </div>`;
}
