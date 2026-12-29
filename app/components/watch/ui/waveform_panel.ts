// @ts-expect-error no @types/p5
import p5 from 'p5';
import { observeWaveformChanges } from '../lib/waveform_updates';
import { strokeWaveform } from '../lib/waveform_path';
import { observeRenderVisibility } from '../../../core/lib/render_visibility';

function requireFn(name: Unsafe, fn: Unsafe) {
  if (typeof fn !== 'function') {
    throw new Error(`setupWaveformP5 requires function: ${name}`);
  }
}

export function setupWaveformP5({
  dom,
  state,
  runtime,
  mountElement = null,
  runtimeKey = 'waveformP5',
  waveformFontFamily,
  waveformPalette,
  formatValue,
  p5Ctor = p5
}: Unsafe = {}) {
  if (!dom || !state || !runtime) {
    throw new Error('setupWaveformP5 requires dom/state/runtime');
  }
  requireFn('waveformFontFamily', waveformFontFamily);
  requireFn('waveformPalette', waveformPalette);
  requireFn('formatValue', formatValue);

  if (typeof p5Ctor !== 'function') {
    throw new Error('setupWaveformP5 requires p5Ctor');
  }

  const hostElement = mountElement || dom.canvasWrap;
  if (!hostElement) {
    throw new Error('setupWaveformP5 requires a mount element');
  }

  const sketch = (p: Unsafe) => {
    const rowMin = 24;
    const margins = 26;
    let rowCount = 0;
    let unsubscribe: (() => void) | undefined;
    let pendingFrame: number | undefined;

    function requestDraw() {
      if (!unsubscribe || pendingFrame !== undefined) return;
      pendingFrame = requestAnimationFrame(() => {
        pendingFrame = undefined;
        if (!unsubscribe) return;
        if (rowCount !== (state.watchRows?.length ?? 0)) resize();
        p.redraw();
      });
    }

    function suspend() {
      unsubscribe?.();
      unsubscribe = undefined;
      if (pendingFrame !== undefined) cancelAnimationFrame(pendingFrame);
      pendingFrame = undefined;
    }

    const resize = () => {
      rowCount = state.watchRows?.length ?? 0;
      const w = Math.max(200, hostElement.clientWidth);
      const h = Math.max(hostElement.clientHeight, rowCount * rowMin + margins);
      hostElement.tabIndex = h > hostElement.clientHeight ? 0 : -1;
      if (w !== p.width || h !== p.height) {
        p.resizeCanvas(w, h, true);
      }
    };

    p.setup = () => {
      const width = Math.max(200, hostElement.clientWidth);
      const height = Math.max(220, hostElement.clientHeight);
      p.createCanvas(width, height).parent(hostElement);
      hostElement.setAttribute('role', 'region');
      hostElement.setAttribute('aria-label', 'Watched signal waveforms');
      runtime[runtimeKey] = p;
      p.textFont(waveformFontFamily(state.theme));
      p.textSize(11);
      p.noLoop();
      const disconnect = observeRenderVisibility(hostElement, visible => {
        if (!visible) return suspend();
        unsubscribe = observeWaveformChanges(runtime, requestDraw);
        resize();
        requestDraw();
      });
      // The sidebar and panel resize handles change the available space
      // without a window resize. Hidden tabs resume at their current size.
      const observer = new ResizeObserver(() => {
        if (!unsubscribe) return;
        resize();
        requestDraw();
      });
      observer.observe(hostElement);
      p.registerMethod('remove', () => {
        observer.disconnect();
        disconnect();
        suspend();
      });
    };

    p.draw = () => {
      // p5 calls draw once even if setup stopped the loop.
      if (!unsubscribe) return;
      const palette = waveformPalette(state.theme);
      p.background(...palette.bg);

      if (!runtime.sim) {
        p.noStroke();
        p.fill(...palette.hint);
        p.text('Initialize simulator to view waveforms', 16, 24);
        return;
      }

      const rows = state.watchRows;
      if (!rows || rows.length === 0) {
        p.noStroke();
        p.fill(...palette.hint);
        p.text('Add watch signals to render traces', 16, 24);
        return;
      }

      const latest = Math.max(1, runtime.parser.latestTime());
      const visibleTicks = 1200;
      const startT = Math.max(0, latest - visibleTicks);
      // Keep hex values out of the trace. Reserve a stable number of digits
      // for each bus so the time axis doesn't jump when the high bits change.
      const glyph = p.textWidth('0');
      const labels = rows.map((row: Unsafe) => `${row.name} [${row.width}]`);
      const digits = Math.max(4, ...rows.map((row: Unsafe) => 2 + Math.ceil(Math.min(64, row.width) / 4)));
      const valueWidth = Math.ceil(glyph * digits) + 16;
      const labelWidth = Math.min(p.width * .48, p.width - valueWidth - 60, 280);
      const longest = Math.max(...labels.map((text: string) => text.length));
      const labelChars = Math.max(4, Math.min(longest, Math.floor((labelWidth - 16) / glyph)));
      const leftPad = Math.ceil(labelChars * glyph) + 16;
      const plotW = p.width - leftPad - valueWidth;
      const rowH = Math.max(rowMin, Math.floor((p.height - margins) / rows.length));
      p.stroke(...palette.axis);
      p.line(leftPad, 0, leftPad, p.height - 20);

      const xFor = (t: Unsafe) => leftPad + ((t - startT) / Math.max(1, latest - startT)) * plotW;
      const yFor = (rowTop: Unsafe, rowHeight: Unsafe, value: Unsafe, width: Unsafe) => {
        if (width <= 1) {
          return value ? rowTop + 6 : rowTop + rowHeight - 6;
        }

        const bits = Math.min(width, 20);
        const max = Math.max(1, (2 ** bits) - 1);
        const clamped = Math.min(value, max);
        return rowTop + rowHeight - 6 - (clamped / max) * (rowHeight - 12);
      };

      rows.forEach((row: Unsafe, i: Unsafe) => {
        const top = 5 + i * rowH;
        const bottom = top + rowH;
        const baseline = top + Math.floor(rowH / 2) + 4;

        p.stroke(...palette.grid);
        p.line(0, bottom, p.width, bottom);

        p.noStroke();
        p.fill(...palette.label);
        const label = labels[i];
        const tail = Math.floor(labelChars / 2);
        p.text(label.length <= labelChars ? label :
          label.slice(0, labelChars - tail - 1) + '…' + label.slice(-tail), 8, baseline);

        const series = runtime.parser.series(row.name);
        const fallback = runtime.parser.value(row.name);
        const initial = fallback == null ? Number(row.value) : fallback;

        p.stroke(...palette.trace);
        strokeWaveform(p.drawingContext, series, startT, latest, initial, xFor,
          value => yFor(top, rowH, value, row.width));

        p.noStroke();
        p.fill(...palette.value);
        const value = formatValue(row.value, row.width);
        p.text(value, p.width - 8 - glyph * value.length, baseline);
      });

      p.noStroke();
      p.fill(...palette.time);
      const time = `t=${latest}`;
      p.text(time, p.width - 8 - glyph * time.length, p.height - 6);
    };
  };

  return new p5Ctor(sketch);
}
