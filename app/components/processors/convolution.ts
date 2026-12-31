import { html, nothing } from 'lit';
import { sampleTensor } from './tensor';

interface DlaPins {
  peek(name: string): number;
  dlaMemory?: Uint8Array;
}

function shade(value: number | null, full: number) {
  if (value == null || value === 0) return '';
  const color = value < 0 ? '255 178 86' : '87 224 245';
  const alpha = .1 + .9 * Math.sqrt(Math.min(1, Math.abs(value) / full));
  return `background-color: rgb(${color} / ${alpha})`;
}

export const firstPixel = { pixel: 3, inputChannel: 0, outputChannel: 0 };
type Selection = typeof firstPixel;

export function convolution(p: DlaPins, selection: Selection, update: (next: Selection) => void) {
  if (!p.dlaMemory) return html`<p>Loading AXI memory…</p>`;
  const { pixel: selected, inputChannel, outputChannel } = selection;
  const { input, kernel, output, contribution, dot } =
    sampleTensor(p.dlaMemory, p.peek('coverage_lo'), p.peek('coverage_hi'), inputChannel, outputChannel);
  const select = (pixel: number) => update({ ...selection, pixel });
  const channel = (label: string, field: 'inputChannel' | 'outputChannel') => html`
    <select aria-label=${label + ' channel'} @change=${(event: Event) =>
      update({ ...selection, [field]: (event.currentTarget as HTMLSelectElement).selectedIndex })}>
      ${Array.from({ length: 8 }, (_, i) => html`
        <option value=${String(i)} .selected=${i === selection[field]}>${label} ${i}</option>`)}
    </select>`;
  const x = selected % 8, y = selected >> 3;
  const point = (i: number) => `(${i % 8}, ${i >> 3})`;
  const inWindow = (i: number) => Math.abs(i % 8 - x) <= 1 && Math.abs((i >> 3) - y) <= 1;
  const move = (event: KeyboardEvent) => {
    let to = selected;
    switch (event.key) {
      case 'ArrowUp': if (y) to -= 8; break;
      case 'ArrowDown': if (y < 7) to += 8; break;
      case 'ArrowLeft': if (x) --to; break;
      case 'ArrowRight': if (x < 7) ++to; break;
      default: return;
    }
    event.preventDefault();
    event.stopPropagation();
    const buttons = (event.currentTarget as HTMLElement).querySelectorAll('button');
    select(to);
    buttons[to].focus({ preventScroll: true });
  };

  const phase = p.peek('failure') ? 'Check failed · code ' + p.peek('failure')
    : p.peek('irq') ? 'Interrupt · ' + (p.peek('cycles') - p.peek('started')) + ' clocks after start'
    : !p.peek('flushed') ? 'Clearing convolution buffer'
    : !p.peek('started') ? 'Configuring · ' + p.peek('csb_writes') + '/' + p.peek('csb_total') + ' writes'
    : p.peek('writes') ? 'Writing the output tensor' : 'Running convolution';
  const result = output[selected];
  return html`
    <div class="proc-chart proc-dla">
      <div class="proc-caption"><span>8 × 8 × 8</span><span>${phase}</span></div>
      <div class="dla-pipeline">
        <div>${channel('Input', 'inputChannel')}
          <div class="dla-grid" role="img" aria-label=${'Input ' + inputChannel + ', highlighted around ' + point(selected)}>
            ${input.map((v, i) => html`<i title=${point(i) + ' · ' + v} style=${shade(v, inputChannel ? 5 : 48)}
                ?data-window=${inWindow(i)}></i>`)}
          </div>
        </div>
        <div>Kernel
          <div class="dla-kernel" aria-label="3 by 3 filter coefficients">
            ${kernel.map(v => html`<b data-sign=${Math.sign(v)}>${v}</b>`)}
          </div>
        </div>
        <div>${channel('Output', 'outputChannel')}
          <div class="dla-grid" role="group" aria-label="Output pixels. Select a pixel or use the arrow keys."
            @keydown=${move}>
            ${output.map((v, i) => {
              const description = point(i) + ' · ' + (v ?? 'Waiting for write');
              return html`<button data-pixel=${i} ?data-pending=${v == null} style=${shade(v, 128)}
                title=${description} aria-label=${description} aria-pressed=${String(i === selected)}
                tabindex=${i === selected ? 0 : -1} @click=${() => select(i)}></button>`;
            })}
          </div>
        </div>
      </div>
      <div class="dla-readout" aria-live="polite">
        <span>Pixel ${point(selected)}</span>
        ${inputChannel || outputChannel ? html`<span>Slice <b>${contribution(selected)}</b></span>` : nothing}
        <span>Sum <b>${dot(selected)}</b></span>
        <span>INT8 <b>${result ?? '—'}</b></span>
      </div>
    </div>
    <div class="proc-stats">
      <div><span>AXI reads</span><strong>${p.peek('reads')}</strong></div>
      <div><span>Pixels written</span><strong>${p.peek('writes')}/64</strong></div>
      <div><span>Bytes checked</span><strong>${p.peek('checked')}/512</strong></div>
    </div>
    <p>${inputChannel || outputChannel
      ? 'Slice shows one input’s contribution. Sum includes all eight inputs. The filter controls output 0.'
      : html`Choose an output pixel to inspect the sum. <span class="dla-cool">Positive</span> and
        <span class="dla-warm">negative</span> values clip at 127 and −128. Try other channels above.`}</p>`;
}
