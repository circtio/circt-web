import { setReadoutText } from '../../../core/lib/dom_updates';
import { createVgaDisplay, VGA_BYTES, VGA_START } from '../../ao486/display';
import { apple2TextLineAddress, screenLayout } from '../../sim/services/machine_io';
import { renderUartTextGrid } from '../lib/uart_text';

function requireFn(name: string, fn: unknown) {
  if (typeof fn !== 'function') {
    throw new Error(`createApple2VisualController requires function: ${name}`);
  }
}

function apple2DecodeChar(code: number) {
  const c = code & 0x7f;
  if (c >= 0x20 && c <= 0x7e) {
    return String.fromCharCode(c);
  }
  return ' ';
}

function decodeTextChar(code: number, textConfig: Unsafe = {}) {
  const charMask = Number.parseInt(textConfig.charMask, 10);
  const asciiMin = Number.parseInt(textConfig.asciiMin, 10);
  const asciiMax = Number.parseInt(textConfig.asciiMax, 10);
  const masked = Number.isFinite(charMask) ? (code & charMask) : (code & 0x7F);
  const min = Number.isFinite(asciiMin) ? asciiMin : 0x20;
  const max = Number.isFinite(asciiMax) ? asciiMax : 0x7E;
  if (masked >= min && masked <= max) {
    return String.fromCharCode(masked);
  }
  return ' ';
}

function parseCssPixelValue(raw: unknown) {
  const value = Number.parseFloat(String(raw ?? '').trim());
  return Number.isFinite(value) ? value : NaN;
}

function uartViewport(outputEl: Element | null | undefined, cols: unknown, rows: unknown) {
  const fallback = {
    width: Math.max(1, Number.parseInt(String(cols), 10) || 80),
    height: Math.max(1, Number.parseInt(String(rows), 10) || 24)
  };
  if (!outputEl || typeof outputEl.clientHeight !== 'number') {
    return fallback;
  }
  const hostHeight = Number(outputEl.clientHeight);
  if (!Number.isFinite(hostHeight) || hostHeight <= 0) {
    return fallback;
  }

  const view = outputEl.ownerDocument?.defaultView || globalThis;
  const computed = typeof view?.getComputedStyle === 'function'
    ? view.getComputedStyle(outputEl)
    : null;
  const padTop = parseCssPixelValue(computed?.paddingTop);
  const padBottom = parseCssPixelValue(computed?.paddingBottom);
  const availableHeight = Math.max(
    0,
    hostHeight
      - (Number.isFinite(padTop) ? padTop : 0)
      - (Number.isFinite(padBottom) ? padBottom : 0)
  );
  const lineHeightPx = parseCssPixelValue(computed?.lineHeight);
  const fontSizePx = parseCssPixelValue(computed?.fontSize);
  const lineHeight = Number.isFinite(lineHeightPx) && lineHeightPx > 0
    ? lineHeightPx
    : (Number.isFinite(fontSizePx) && fontSizePx > 0 ? fontSizePx * 1.35 : 16);
  if (!Number.isFinite(lineHeight) || lineHeight <= 0) {
    return fallback;
  }

  // Reflow serial output to fit the viewport. Leave a little room around
  // each monospace cell for font substitution and fractional pixel rounding.
  const padX = (parseCssPixelValue(computed?.paddingLeft) || 0) + (parseCssPixelValue(computed?.paddingRight) || 0);
  const columns = Math.floor((outputEl.clientWidth - padX) / (fontSizePx * 0.62));
  const lines = Math.floor(availableHeight / lineHeight);
  return {
    width: columns > 0 ? Math.min(columns, fallback.width) : fallback.width,
    height: lines > 0 ? lines : fallback.height
  };
}

export function createApple2VisualController({
  dom,
  state,
  runtime,
  isApple2UiEnabled,
  updateIoToggleUi,
  renderApple2DebugRows,
  apple2HiresLineAddress
}: Unsafe = {}) {
  if (!dom || !state || !runtime) {
    throw new Error('createApple2VisualController requires dom/state/runtime');
  }
  requireFn('isApple2UiEnabled', isApple2UiEnabled);
  requireFn('updateIoToggleUi', updateIoToggleUi);
  requireFn('renderApple2DebugRows', renderApple2DebugRows);
  requireFn('apple2HiresLineAddress', apple2HiresLineAddress);

  function currentIoConfig() {
    return state.apple2?.ioConfig || {};
  }

  let pendingScreen: { sim: unknown; again: boolean } | undefined;
  let vgaScreen: ReturnType<typeof createVgaDisplay> | undefined;

  function readUartText(length: number) {
    const sim = runtime?.sim;
    if (!sim) {
      return new Uint8Array(0);
    }
    if (typeof sim.runner_riscv_uart_tx_bytes !== 'function') {
      return new Uint8Array(0);
    }
    const maxBytes = Math.max(0, Number.isFinite(length) ? Math.trunc(length) : 0);
    if (maxBytes <= 0) {
      return new Uint8Array(0);
    }

    if (typeof sim.runner_riscv_uart_tx_len === 'function') {
      const txLen = Number(sim.runner_riscv_uart_tx_len());
      const txLimit = Number.isFinite(txLen) ? Math.max(0, txLen) : 0;
      const readLen = Math.max(0, Math.min(maxBytes, txLimit));
      if (readLen > 0) {
        const offset = Math.max(0, txLimit - readLen);
        const bytes = sim.runner_riscv_uart_tx_bytes(offset, readLen);
        if (bytes && typeof bytes.length === 'number' && bytes.length > 0) {
          return bytes;
        }
      }
    }

    const fallback = sim.runner_riscv_uart_tx_bytes(0, maxBytes);
    if (fallback && typeof fallback.length === 'number' && fallback.length > 0) {
      return fallback;
    }
    return new Uint8Array(0);
  }

  async function refreshApple2Screen() {
    if (state.activeTab === 'ioTab' && runtime.overview?.views?.displayEnabled === false) return;
    if (!dom.apple2TextScreen || (state.activeTab && state.activeTab !== 'ioTab' && !runtime.overview?.inset && !runtime.program?.visible)) {
      return;
    }
    const enabled = isApple2UiEnabled();
    const ioConfig = currentIoConfig();
    if (vgaScreen && (!enabled || vgaScreen.sim !== runtime.sim || ioConfig.display?.mode !== 'vga_text'
      || ioConfig.display?.enabled === false)) {
      vgaScreen.dispose();
      vgaScreen = undefined;
    }
    if (!enabled) {
      dom.apple2TextScreen.textContent = 'Load a runner with memory + I/O support to use this tab.';
      if (dom.apple2HiresCanvas) {
        const ctx = dom.apple2HiresCanvas.getContext('2d');
        if (ctx) {
          ctx.clearRect(0, 0, dom.apple2HiresCanvas.width, dom.apple2HiresCanvas.height);
        }
      }
      updateIoToggleUi();
      return;
    }

    updateIoToggleUi();
    if (ioConfig.display && ioConfig.display.enabled === false) {
      dom.apple2TextScreen.textContent = 'Display is disabled for this runner configuration.';
      if (dom.apple2HiresCanvas) {
        const ctx = dom.apple2HiresCanvas.getContext('2d');
        if (ctx) {
          ctx.clearRect(0, 0, dom.apple2HiresCanvas.width, dom.apple2HiresCanvas.height);
        }
      }
      return;
    }
    const displayMode = String(
      ioConfig.display?.mode || (runtime.sim.runner_kind?.() === 'apple2' ? 'apple2' : 'text')
    );

    // The Game Boy panel draws its hardware LCD on VBlank and paused steps.
    if (displayMode === 'gameboy' || displayMode === 'processor') return;

    const textConfig = ioConfig.display?.text || {};
    if (displayMode === 'uart') {
      const { width, height } = uartViewport(dom.apple2TextScreen, textConfig.width, textConfig.height);
      const uartBytes = readUartText(width * height);
      setReadoutText(dom.apple2TextScreen, uartBytes.length
        ? renderUartTextGrid(uartBytes, { width, height, textConfig }) : 'No UART output yet.');
      return;
    }

    const { width, height, rowStride, rowLayout, dumpStart, dumpLength } = screenLayout(textConfig, displayMode);
    const useHires = () => displayMode === 'apple2' && !!state.apple2.displayHires && !!dom.apple2HiresCanvas;
    const hires = useHires();
    const sim = runtime.sim;
    if (displayMode === 'vga_text' && !vgaScreen) {
      vgaScreen = createVgaDisplay(sim, dom.apple2HiresCanvas, dom.apple2TextScreen);
    }
    const vga = vgaScreen;
    const start = vga ? VGA_START : hires ? 0x2000 : dumpStart;
    const length = vga ? VGA_BYTES : hires ? 0x2000 : dumpLength;
    let bytes: Uint8Array;
    if (sim?.readScreen || vga) {
      // A worker may finish many clock batches between paints. Read only
      // the visible page, keeping one outstanding read and a single retry.
      if (pendingScreen && pendingScreen.sim === sim) {
        pendingScreen.again = true;
        return;
      }
      const generation = sim.generation;
      const request = { sim, again: false };
      pendingScreen = request;
      try {
        bytes = sim.readScreen ? await sim.readScreen(start, length, !hires)
          : await sim.memory_read(start, length, { mapped: true });
        if (vga) await vga.ready;
      } finally {
        if (pendingScreen === request) pendingScreen = undefined;
      }
      if (runtime.sim !== sim || sim.closed || (state.activeTab && state.activeTab !== 'ioTab' && !runtime.overview?.inset && !runtime.program?.visible)) return;
      if (request.again) void refreshApple2Screen();
      if (generation !== sim.generation || hires !== useHires() || vga !== vgaScreen) return;
    } else {
      bytes = sim?.memory_read?.(start, length, { mapped: !hires }) ?? new Uint8Array();
    }

    if (displayMode === 'sparc64') {
      runtime.overview?.sparcScreen(bytes);
      return;
    }
    if (vga) {
      if (bytes?.length >= VGA_BYTES) {
        vga.draw(bytes);
        runtime.overview?.screenBytes(start, bytes.subarray(0, VGA_BYTES));
      }
      return;
    }
    if (bytes?.length) runtime.overview?.screenBytes(start, bytes);
    if (hires) {
      const mem = bytes;
      if (!mem || mem.length === 0) {
        dom.apple2TextScreen.textContent = 'Apple II hi-res page unavailable';
        return;
      }

      const canvas = dom.apple2HiresCanvas;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        return;
      }

      const image = ctx.createImageData(canvas.width, canvas.height);
      const out = image.data;

      for (let row = 0; row < 192; row += 1) {
        const lineBase = apple2HiresLineAddress(row) - 0x2000;
        for (let byteCol = 0; byteCol < 40; byteCol += 1) {
          const b = mem[lineBase + byteCol] || 0;
          const palette = (b >> 7) & 1;

          for (let bit = 0; bit < 7; bit += 1) {
            const pixelOn = (b >> bit) & 1;
            const x = byteCol * 7 + bit;
            const idx = (row * canvas.width + x) * 4;

            if (!pixelOn) {
              out[idx + 0] = 5;
              out[idx + 1] = 12;
              out[idx + 2] = 20;
              out[idx + 3] = 255;
              continue;
            }

            if (!state.apple2.displayColor) {
              out[idx + 0] = 140;
              out[idx + 1] = 255;
              out[idx + 2] = 170;
              out[idx + 3] = 255;
              continue;
            }

            const parity = (x + palette) & 1;
            if (palette === 0) {
              if (parity === 0) {
                out[idx + 0] = 120;
                out[idx + 1] = 255;
                out[idx + 2] = 120;
              } else {
                out[idx + 0] = 255;
                out[idx + 1] = 120;
                out[idx + 2] = 210;
              }
            } else if (parity === 0) {
              out[idx + 0] = 120;
              out[idx + 1] = 170;
              out[idx + 2] = 255;
            } else {
              out[idx + 0] = 255;
              out[idx + 1] = 195;
              out[idx + 2] = 120;
            }
            out[idx + 3] = 255;
          }
        }
      }

      ctx.putImageData(image, 0, 0);
      return;
    }

    const dump = bytes;
    if (!dump || dump.length === 0) {
      dom.apple2TextScreen.textContent = 'Runner text page unavailable';
      return;
    }

    const lines = [];
    for (let row = 0; row < height; row += 1) {
      const base = rowLayout === 'apple2'
        ? (apple2TextLineAddress(row) - dumpStart)
        : (row * rowStride);
      let line = '';
      for (let col = 0; col < width; col += 1) {
        const byte = dump[base + col] || 0;
        line += rowLayout === 'apple2'
          ? apple2DecodeChar(byte)
          : decodeTextChar(byte, textConfig);
      }
      lines.push(line);
    }
    setReadoutText(dom.apple2TextScreen, lines.join('\n'));
  }

  function refreshApple2Debug() {
    if (!isApple2UiEnabled()) {
      renderApple2DebugRows(dom, [], 'Speaker toggles: -', false);
      return;
    }

    const ioConfig = currentIoConfig();
    const watchSignals = Array.isArray(ioConfig.watchSignals) && ioConfig.watchSignals.length > 0
      ? ioConfig.watchSignals
      : ['pc_debug', 'opcode_debug', 'a_debug', 'x_debug', 'y_debug', 's_debug', 'p_debug', 'speaker'];
    // Some standalone cores expose register ports in place of a board's
    // debug aliases. In that case inspect the model's actual output names.
    const names = watchSignals.some((name: string) => runtime.sim.has_signal(name))
      ? watchSignals : runtime.sim.output_names?.() || [];
    const rows = [];
    for (const name of names.slice(0, 12)) {
      if (!runtime.sim.has_signal(name)) {
        continue;
      }
      const value = Number(runtime.sim.peek(name)) >>> 0;
      const bits = runtime.irMeta?.widths?.get(name);
      const width = bits ? Math.max(2, Math.ceil(bits / 4)) : (value > 0xffff ? 8 : value > 255 ? 4 : 2);
      const rendered = `0x${value.toString(16).toUpperCase().padStart(width, '0')}`;
      rows.push([name, rendered]);
    }
    if (rows.length === 0) {
      rows.push(['-', 'No configured debug signals']);
    }

    const toggles = state.apple2.lastCpuResult?.speaker_toggles || state.apple2.lastSpeakerToggles || 0;
    renderApple2DebugRows(dom, rows, `Speaker toggles (last batch): ${toggles}`, true);
  }

  return {
    refreshApple2Screen,
    refreshApple2Debug
  };
}
