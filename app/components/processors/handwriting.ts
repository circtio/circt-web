import { html } from 'lit';
import { normalizeDigit, padSize } from './mnist';

// Keep the pencil surface separate from the worker's input. Only Classify
// commits a centered, 28 × 28 copy. No drawing goes into a link or storage.
export class Handwriting {
  private pad = document.createElement('canvas');
  private ctx = this.pad.getContext('2d', { willReadFrequently: true })!;
  private point = { x: padSize / 2, y: padSize / 2 };
  private pen = false;
  private pointer?: number;
  private hasInk = false;

  constructor(private refresh: () => void, private submit: (image: Uint8Array) => void) {
    const pad = this.pad;
    pad.width = pad.height = padSize;
    pad.tabIndex = 0;
    pad.dataset.pad = '';
    pad.setAttribute('aria-label', 'Draw a digit');
    pad.setAttribute('aria-describedby', 'digitInstructions');
    pad.setAttribute('role', 'application');
    this.ctx.lineWidth = 12;
    this.ctx.strokeStyle = this.ctx.fillStyle = '#fff';
    this.ctx.lineCap = 'round';
    this.ctx.lineJoin = 'round';
    pad.onpointerdown = e => {
      if (e.button || this.pointer != null) return;
      pad.setPointerCapture(e.pointerId);
      this.pointer = e.pointerId;
      this.pen = false;
      this.move(e, false);
    };
    pad.onpointermove = e => {
      if (this.pointer === e.pointerId) this.move(e, true);
    };
    pad.onpointerup = e => {
      if (this.pointer === e.pointerId) this.move(e, true);
    };
    pad.onlostpointercapture = () => { this.pointer = undefined; };
    pad.onkeydown = e => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const { x, y } = this.point;
      const step = e.shiftKey ? 12 : 4;
      switch (e.key) {
        case 'ArrowLeft': this.set(x - step, y, this.pen); break;
        case 'ArrowRight': this.set(x + step, y, this.pen); break;
        case 'ArrowUp': this.set(x, y - step, this.pen); break;
        case 'ArrowDown': this.set(x, y + step, this.pen); break;
        case ' ':
          if (!e.repeat) {
            this.pen = !this.pen;
            this.set(x, y, this.pen, false);
          }
          break;
        case 'Delete': this.clear(); break;
        case 'Enter': this.classify(); break;
        default: return;
      }
      e.stopPropagation();
      e.preventDefault();
    };
  }

  private move(event: PointerEvent, connect: boolean) {
    const rect = this.pad.getBoundingClientRect();
    this.set((event.clientX - rect.left) * padSize / rect.width,
      (event.clientY - rect.top) * padSize / rect.height, true, connect);
  }

  private set(x: number, y: number, write: boolean, connect = true) {
    const limit = (v: number) => Math.max(0, Math.min(padSize, v));
    x = limit(x);
    y = limit(y);
    if (write) {
      const ctx = this.ctx;
      ctx.beginPath();
      if (connect) {
        ctx.moveTo(this.point.x, this.point.y);
        ctx.lineTo(x, y);
        ctx.stroke();
      } else {
        ctx.arc(x, y, ctx.lineWidth / 2, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    this.point = { x, y };
    const style = this.pad.parentElement!.style;
    style.setProperty('--pen-x', x / padSize * 100 + '%');
    style.setProperty('--pen-y', y / padSize * 100 + '%');
    style.setProperty('--pen', this.pen ? 'var(--gold)' : 'var(--sky)');
    if (write && !this.hasInk) {
      this.hasInk = true;
      this.refresh();
    }
  }

  focus() { this.pad.focus({ preventScroll: true }); }

  private clear() {
    this.ctx.clearRect(0, 0, padSize, padSize);
    this.hasInk = this.pen = false;
    this.set(padSize / 2, padSize / 2, false);
    this.refresh();
  }

  private classify() {
    if (!this.hasInk) return;
    const rgba = this.ctx.getImageData(0, 0, padSize, padSize).data;
    const pixels = normalizeDigit(Uint8Array.from({ length: padSize ** 2 }, (_, i) => rgba[4 * i + 3]));
    if (pixels) this.submit(pixels);
  }

  view() {
    return html`<div class="mnist-editor">
      <div class="mnist-pad" data-empty=${String(!this.hasInk)}>${this.pad}</div>
      <div class="mnist-help">
        <strong>Draw one digit</strong>
        <p>Use a mouse, finger or pen. The chip receives a centered 28 × 28 image.</p>
        <p id="digitInstructions">Arrow keys move the pen. Space toggles ink. Enter classifies.</p>
        <div class="mnist-actions">
          <button ?disabled=${!this.hasInk} @click=${() => this.clear()}>Clear</button>
          <button ?disabled=${!this.hasInk} @click=${() => this.classify()}>Classify</button>
        </div>
      </div>
    </div>`;
  }
}
