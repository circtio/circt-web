import { html, type TemplateResult } from 'lit-html';
import { ref } from 'lit-html/directives/ref.js';
import { apple2TextLineAddress } from '../../app/components/sim/services/machine_io';
import { hex } from '../clocked';
import type { Command, Sample } from '../protocol';

// The display decodes the sampled text page. Its grid, cursor and font
// are annotations, independent of the simulated machine's video output.
function display(canvas: HTMLCanvasElement, text: string, row: number, col: number) {
  const ctx = canvas.getContext('2d', { alpha: false });
  if (!ctx) throw new Error('The Apple II text display needs a 2D canvas');
  ctx.fillStyle = '#081e20';
  ctx.fillRect(0, 0, 800, 600);
  if (row >= 0) {
    ctx.fillStyle = '#144138';
    ctx.fillRect(0, row * 25, 800, 25);
    ctx.fillStyle = '#ffda77';
    ctx.fillRect(col * 20, row * 25, 20, 25);
  }
  ctx.font = 'bold 26px monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  text.split('\n').forEach((line, y) => {
    for (let x = 0; x < line.length; x++) {
      if (line[x] === ' ') continue;
      ctx.fillStyle = x === col && y === row ? '#081e20' : '#a4ffbf';
      ctx.fillText(line[x], x * 20 + 10, y * 25 + 13);
    }
  });
}

export function apple2View({ text, pins }: Sample, send: (command: Command) => void): TemplateResult {
  const { addr, byte, x, pc, a, line, column, baseLow, baseHigh } = pins;
  const address = (value: number) => send({ type: 'control', name: 'address', value });
  const mark = (value: number) => send({ type: 'control', name: 'byte', value });
  const position = line ? `Line ${line} · Column ${column}` : 'No visible cell';
  function click(e: MouseEvent) {
    const bounds = (e.currentTarget as HTMLCanvasElement).getBoundingClientRect();
    const row = Math.floor((e.clientY - bounds.top) * 24 / bounds.height);
    const col = Math.floor((e.clientX - bounds.left) * 40 / bounds.width);
    if (row >= 0 && row < 24 && col >= 0 && col < 40) address(apple2TextLineAddress(row) + col);
  }
  function key(e: KeyboardEvent) {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.key === 'ArrowRight') address(Math.min(0x7FF, addr + 1));
    else if (e.key === 'ArrowLeft') address(Math.max(0x400, addr - 1));
    else if (e.key === 'ArrowUp' && line > 1) address(apple2TextLineAddress(line - 2) + column - 1);
    else if (e.key === 'ArrowDown' && line && line < 24) address(apple2TextLineAddress(line) + column - 1);
    else if (e.key.length === 1 && /^[ -_]$/.test(e.key.toUpperCase())) mark(e.key.toUpperCase().charCodeAt(0) | 0x80);
    else return;
    e.preventDefault();
  }
  return html`<div class="a2-body">
    <div class="a2-picture">
      <div class="a2-tube"><canvas width="800" height="600" tabindex="0"
        aria-label="Apple II text page. Pick a cell, move with arrow keys or type a character."
        @click=${click} @keydown=${key}
        ${ref(node => { if (node) display(node as HTMLCanvasElement, text!, line - 1, column - 1); })}></canvas>
      </div>
      <div class="a2-position">
        <span data-pin="line">${position}</span><span>40 × 24</span>
      </div>
    </div>
    <div class="a2-state">
      <div class="a2-write">
        <div class="a2-label">RAM write</div>
        <div class="a2-transaction">
          <strong data-pin="byte">${hex(byte)}</strong> → <strong data-pin="addr">${hex(addr, 4)}</strong>
        </div>
        <div class="a2-instruction">STA ${hex((baseHigh << 8) | baseLow, 4)},X</div>
      </div>
      <dl class="a2-registers" aria-label="6502 registers">
        ${[['A', hex(a)], ['X', hex(x)], ['PC', hex(pc, 4)]].map(([name, value]) =>
          html`<div><dt>${name}</dt><dd data-register=${name}>${value}</dd></div>`)}
      </dl>
      <div class="a2-charset">
        <div class="a2-label">Write a character</div>
        <div class="choices" role="group" aria-label="Character">
          ${['*', '#', 'A', ' '].map(char => {
            const value = char.charCodeAt(0) | 0x80;
            return html`<button @click=${() => mark(value)} aria-pressed=${String(byte === value)}
              title=${hex(value)}>${char === ' ' ? 'Space' : char}</button>`;
          })}
        </div>
        <p>Pick a cell or type on the screen.</p>
      </div>
    </div>
    <label class="a2-address">
      <span>$0400</span>
      <input type="range" min="1024" max="2047" .value=${String(addr)}
        @input=${(e: Event) => address((e.currentTarget as HTMLInputElement).valueAsNumber)}
        aria-label="Text page address" aria-valuetext=${hex(addr, 4) + ', ' + position}>
      <span>$07FF</span>
    </label>
  </div>`;
}
