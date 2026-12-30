import { html, render } from 'lit';
import { guest } from './model';
import { rowsPerCore } from './progress';
import type { SparcScreen } from './screen';
import { SPARC_STYLE } from './style';

const colors = [[71, 226, 246], [193, 149, 255]];
const status = { pending: 'Drawing', passed: 'Verified', failed: 'Check failed', timeout: 'Timed out' };
const decimal = new Intl.NumberFormat('en-US');

// Each set bit in the guest's framebuffer lights one pixel. Even and odd
// lines come from different writers and may complete at different times.
export function trianglePixels(screen: SparcScreen | null, program = false) {
  const pixels = new Uint8ClampedArray(guest.width * guest.height * 4);
  let lit = 0;
  if (screen) {
    for (let y = 0; y < guest.height; y++) {
      const core = y % 2;
      if (!program && (y >> 1) >= screen.cores[core].rows) continue;
      const [r, g, b] = colors[core];
      for (let x = 0; x < guest.width; x++) {
        const i = y * guest.width + x;
        if (!(screen.frame[i >> 3] & (128 >> (i & 7)))) continue;
        pixels[4 * i] = r;
        pixels[4 * i + 1] = g;
        pixels[4 * i + 2] = b;
        pixels[4 * i + 3] = 255;
        lit++;
      }
    }
  }
  return { pixels, lit };
}

export function renderSparcDisplay(container: HTMLElement, screen: SparcScreen | null, program = false) {
  const { pixels, lit } = trianglePixels(screen, program);
  const state = screen?.status ?? 'pending';
  const label = state === 'pending' && !screen?.cycles ? 'Ready' : status[state];
  const corePanel = (id: number) => {
    const core = screen?.cores[id];
    const rows = core?.rows ?? 0;
    const parity = id ? 'Odd' : 'Even';
    return html`<div class="sp-core" data-core=${id} style=${`--ink:rgb(${colors[id].join(',')})`}>
      <div><i></i><b>Core ${id}</b><span>${parity} rows</span><strong>${rows}/${rowsPerCore}</strong></div>
      <progress aria-label=${`Core ${id} completed rows`} max=${rowsPerCore} value=${rows}></progress>
    </div>`;
  };
  render(html`<style>${SPARC_STYLE}</style>
    <div class="sp-board" data-status=${state}>
      <header>
        <span>${program ? 'Shared RAM' : 'Rule 90'} <small>· ${guest.width} × ${guest.height}</small></span>
        <b>${decimal.format(lit)} pixels</b><strong role="status">${program ? '0x2000' : label}</strong>
      </header>
      <div class="sp-raster">
        <canvas width=${guest.width} height=${guest.height} role="img"
          aria-label=${program ? 'One-bit framebuffer in shared RAM' : 'Sierpiński triangle drawn from shared RAM. Cyan pixels are even rows and purple pixels are odd rows.'}></canvas>
      </div>
      ${program ? '' : html`<footer>${corePanel(0)}${corePanel(1)}</footer>`}
    </div>`, container);
  const canvas = container.querySelector('canvas')!;
  canvas.getContext('2d')!.putImageData(new ImageData(pixels, guest.width, guest.height), 0, 0);
}
