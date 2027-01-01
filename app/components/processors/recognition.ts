import { html, nothing } from 'lit';
import { guard } from 'lit/directives/guard.js';
import { drawingVariant, experiments, firstDigit } from './experiments';
import { Handwriting } from './handwriting';
import { digitScores, featureMaps, maps } from './mnist';

type Snapshot = { peek(name: string): number; dlaMemory?: Uint8Array };
const pages = maps.flatMap(({ side, groups }, layer) =>
  Array.from({ length: groups }, (_, group) => ({
    layer, group, side, id: layer + '-' + group,
    label: 'Layer ' + (layer + 1) + ' · ' + side + ' × ' + side + ' · Ch ' + (8 * group) + '–' + (8 * group + 7)
  })));

function bitmap(pixels: Uint8Array, side: number, label: string) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = side;
  canvas.setAttribute('role', 'img');
  canvas.setAttribute('aria-label', label);
  const ctx = canvas.getContext('2d')!;
  const image = ctx.createImageData(side, side);
  // Input is grayscale. Use a common square-root scale for all ReLU maps
  // so small positive activations stay visible beside stronger ones.
  pixels.forEach((v, i) => {
    const level = side === 28 ? v / 127 : Math.sqrt(v / 127);
    image.data.set(side === 28 ? [240, 249, 255, level * 255] : [93, 222, 252, level * 255], i * 4);
  });
  ctx.putImageData(image, 0, 0);
  return canvas;
}

function histogram(scores: number[] | undefined, winner?: number) {
  return html`<div class="mnist-scores">
    <div class="mnist-caption"><span>Digit</span><span>INT8 score</span></div>
    <ol start="0" aria-label="Signed scores by digit">
      ${Array.from({ length: 10 }, (_, i) => {
        const value = scores?.[i];
        const width = Math.abs(value ?? 0) / 128 * 50;
        return html`<li data-winner=${winner === i ? '' : nothing}>
          <span>${i}</span>
          <div class="mnist-track" aria-hidden="true">
            <i class=${value != null && value < 0 ? 'negative' : 'positive'} style=${'width:' + width + '%'}></i>
          </div>
          <b data-score=${i}>${value ?? '—'}</b>
        </li>`;
      })}
    </ol>
  </div>`;
}

export class Recognition {
  private editor?: Handwriting;
  private page = pages[0];
  private variant = -1;
  private pending?: Uint8Array;

  constructor(private root: HTMLElement) {}

  private showMaps(memory: Uint8Array, done: number, refresh: () => void) {
    const { side, group, layer } = this.page;
    const ready = done > layer;
    const choose = (event: Event) => {
      const id = (event.target as HTMLSelectElement).value;
      this.page = pages.find(p => p.id === id)!;
      refresh();
    };
    return html`<div class="mnist-features">
      <label>Feature maps
        <select aria-label="Feature maps" @change=${choose}>
          ${pages.map(page => html`<option value=${page.id} .selected=${page === this.page}>${page.label}</option>`)}
        </select>
      </label>
      <div class="mnist-maps">
        ${guard([ready, this.page, this.variant], () => ready
          ? featureMaps(memory, layer, group).map((data, i) =>
              bitmap(data, side, 'Layer ' + (layer + 1) + ', channel ' + (group * 8 + i) + ', peak ' + Math.max(...data)))
          : Array.from({ length: 8 }, () => html`<i></i>`))}
      </div>
    </div>`;
  }

  render(p: Snapshot, variant: number, label: string, link: (demo: string, variant?: string) => string, refresh: () => void) {
    if (variant !== this.variant) {
      this.variant = variant;
      this.editor = undefined;
    }
    const memory = p.dlaMemory;
    const cycles = p.peek('cycles');
    const done = p.peek('layers_done');
    const passed = p.peek('status') === 1 && done === 5 && p.peek('irq') === 1;
    const winner = passed ? p.peek('digit') : undefined;
    const sample = variant === drawingVariant ? null : variant - firstDigit;
    const heading = sample == null ? 'Your drawing' : 'Test #' + p.peek('sample_index');
    const phase = p.peek('status') || !cycles ? label
      : !p.peek('flushed') ? 'Clearing buffer' : 'Layer ' + (done + 1) + ' of 5';
    if (!memory) return html`<p>Loading the input image…</p>`;
    // All drawings share a variant. A paused or in-flight frame may still
    // describe the previous one. Wait for the new grayscale input in AXI.
    if (this.pending && sample == null && this.pending.every((v, i) => (v >> 1) === memory[8 * i])) {
      this.pending = undefined;
    }

    const draw = () => {
      if (this.editor) this.editor = undefined;
      else this.editor = new Handwriting(refresh, image => {
        this.pending = image;
        this.editor = undefined;
        refresh();
        this.root.dispatchEvent(new CustomEvent('mnist-run', { detail: image }));
      });
      refresh();
      this.editor?.focus();
    };
    const browse = (e: MouseEvent) => {
      if (!e.button && !e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey) {
        this.editor = undefined;
        this.pending = undefined;
      }
    };
    return html`
      <div class="proc-top">
        <strong>${this.editor ? 'Handwriting' : this.pending ? 'Preparing image' : passed ? 'Hardware verified' : label}</strong>
        <span>${this.editor ? '28 × 28' : (this.pending ? '0' : cycles.toLocaleString('en-US')) + ' clocks'}</span>
      </div>
      <nav aria-label="MNIST samples" class="mnist-samples">
        ${experiments.nvdla.variants.slice(firstDigit).map((v, i) => html`
          <a data-variant=${v.id} data-index=${firstDigit + i} href=${link('mnist', v.id)} title=${v.description}
            aria-label=${v.description} aria-current=${!this.editor && !this.pending && sample === i ? 'page' : nothing}
            @click=${browse}>${v.label}</a>`)}
        <button @click=${draw} ?disabled=${!!this.pending} aria-pressed=${String(!!this.editor)}>
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"
            stroke-linejoin="round" aria-hidden="true"><path d="m4 16 -1 5 5 -1 13 -13 -4 -4zM14 6l4 4"/></svg>
          ${this.editor ? 'Cancel' : 'Draw'}
        </button>
      </nav>
      ${this.editor ? this.editor.view() : this.pending ? html`<p>Loading the new drawing…</p>` : html`
        <div class="mnist-body">
          <div class="mnist-input">
            <div class="mnist-caption"><span>${heading}</span><span>28 × 28</span></div>
            <div class="mnist-image">
              ${guard([variant], () => bitmap(
                Uint8Array.from({ length: 784 }, (_, i) => memory[8 * i]), 28, heading + ', grayscale input'))}
            </div>
            <div class="mnist-result" role="status">
              ${winner == null ? html`<span>${phase}</span>` : html`
                <b data-prediction=${winner}>${winner}</b>
                <span>Prediction<small>${sample == null ? 'Handwritten'
                  : (winner === sample ? 'Matches label ' : 'Actual label ') + sample}</small></span>`}
            </div>
          </div>
          ${histogram(passed ? digitScores(memory) : undefined, winner)}
        </div>
        ${this.showMaps(memory, done, refresh)}
        <div class="mnist-foot">
          <span>${done}/5 layers · ${p.peek('checked').toLocaleString('en-US')}/8,240 bytes checked</span>
          <a href=${link('filters')}>Inspect filters</a>
        </div>`}
    `;
  }
}
