import { LitElement, html, css } from 'lit';

class RhdlMemoryView extends LitElement {
  [key: string]: Unsafe;
  static properties = {
    dumpText: { state: true },
    disasmText: { state: true },
    sourceFile: { state: true },
    disasmLines: { state: true },
    dumpRows: { state: true },
    followPc: { state: true },
    pcAddress: { state: true },
    windowStart: { state: true },
    addressSpace: { state: true },
    bytesPerRow: { state: true },
    displayLimit: { state: true }
  };

  static styles = css`
    :host {
      display: block;
      container-type: inline-size;
    }
    .memory-split {
      display: grid;
      gap: 10px;
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
    h3 {
      margin: 6px 0;
      color: var(--muted);
      font: 560 12px/1.45 var(--ui, sans-serif);
    }
    pre {
      position: relative;
      margin: 0;
      padding: 10px;
      border: 1px solid var(--line);
      border-radius: 6px;
      background: #0c1320;
      color: #d6dfea;
      color-scheme: dark;
      font-family: var(--mono, monospace);
      font-size: 12px;
      line-height: 1.45;
      overflow: auto;
      height: clamp(260px, 51dvh, 720px);
      white-space: pre;
    }
    .changed-byte {
      border-radius: 3px;
      font-weight: 600;
      text-decoration: underline;
    }
    .byte-read {
      background: #7deab9;
      color: #001407;
      box-shadow: 0 0 0 1px #7deab9;
    }
    .byte-write {
      background: #ff8d93;
      color: #1a0303;
      box-shadow: 0 0 0 1px #ff8d93;
    }
    .pc-byte {
      outline: 1px solid #82acff;
      outline-offset: 1px;
      border-radius: 2px;
    }
    /* Disassembly syntax coloring */
    .asm-prefix { color: #99a9c0; }
    .asm-marker { background: #243b68; color: #dceaff; font-weight: 600; }
    .asm-arith { color: #61afef; }
    .asm-load { color: #98c379; }
    .asm-store { color: #e06c75; }
    .asm-branch { color: #c678dd; }
    .asm-jump { color: #d19a66; }
    .asm-imm { color: #56b6c2; }
    .asm-sys { color: #e5c07b; }
    .asm-amo { color: #f69181; }
    .src-fn { color: #e5c07b; font-weight: 600; }
    .src-line { color: #a4acbb; font-style: italic; }
    @container (max-width: 795px) {
      .memory-split {
        grid-template-columns: minmax(0, 1fr);
      }
      pre {
        height: clamp(180px, 29dvh, 320px);
      }
    }
  `;

  constructor() {
    super();
    this.dumpText = '';
    this.disasmText = '';
    this.disasmLines = null;
    this.dumpRows = [];
    this.followPc = false;
    this.pcAddress = null;
    this.windowStart = 0;
    this.addressSpace = 0x10000;
    this.bytesPerRow = 16;
    this.displayLimit = 16;
  }

  connectedCallback() {
    super.connectedCallback();
    this.updateComplete.then(() => {
      const pre = this.renderRoot.querySelector('#memoryDumpPre');
      if (!this.isConnected || !pre) return;
      this.resizeObserver ??= new ResizeObserver(([entry]) => {
        // Keep the complete address and hex bytes visible. The simulator
        // continues to provide the same snapshot regardless of panel size.
        const width = entry.contentRect.width;
        if (width > 0) this.displayLimit = width >= 448 ? 16 : width >= 272 ? 8 : 4;
      });
      this.resizeObserver.observe(pre);
    });
  }

  disconnectedCallback() {
    this.resizeObserver?.disconnect();
    super.disconnectedCallback();
  }

  get displayBytesPerRow() {
    return Math.min(this.bytesPerRow, this.displayLimit);
  }

  setViewModel(viewModel: Unsafe) {
    this.dumpText = String(viewModel?.dumpText || '');
    this.sourceFile = viewModel?.sourceFile;
    this.disasmText = String(viewModel?.disasmText || '');
    this.disasmLines = Array.isArray(viewModel?.disasmLines) ? viewModel.disasmLines : null;
    this.dumpRows = Array.isArray(viewModel?.dumpRows) ? viewModel.dumpRows : [];
    this.followPc = !!viewModel?.followPc;
    this.pcAddress = Number.isFinite(viewModel?.pcAddress) ? Number(viewModel.pcAddress) : null;
    this.windowStart = Number.isFinite(viewModel?.windowStart) ? Number(viewModel.windowStart) : 0;
    this.addressSpace = Number.isFinite(viewModel?.addressSpace) && Number(viewModel.addressSpace) > 0
      ? Number(viewModel.addressSpace)
      : 0x10000;
    this.bytesPerRow = Number.isFinite(viewModel?.bytesPerRow) && Number(viewModel.bytesPerRow) > 0
      ? Number(viewModel.bytesPerRow)
      : 16;
  }

  updated(changed: Unsafe) {
    if (!this.followPc || this.pcAddress == null) {
      return;
    }
    if (
      changed.has('followPc')
      || changed.has('pcAddress')
      || changed.has('windowStart')
      || changed.has('dumpRows')
      || changed.has('displayLimit')
      || changed.has('disasmText')
      || changed.has('disasmLines')
    ) {
      this.scrollToPcRow();
    }
  }

  scrollToPcRow() {
    // Hex rows wrap at different widths and instructions have variable
    // length. Center each marker directly to avoid cumulative line-height
    // rounding errors on a full 64 KiB memory dump.
    for (const pre of this.renderRoot.querySelectorAll('pre')) {
      const marker = pre.querySelector<HTMLElement>('.pc-byte, .asm-marker');
      pre.scrollTop = marker ? marker.offsetTop - (pre.clientHeight - marker.offsetHeight) / 2 : 0;
    }
  }

  renderDumpRows() {
    if (!Array.isArray(this.dumpRows) || this.dumpRows.length === 0) {
      return this.dumpText;
    }

    const width = this.displayBytesPerRow;
    const lines = [];
    for (const row of this.dumpRows) {
      const base = Number.parseInt(row.addressHex, 16);
      for (let offset = 0; offset < row.bytes.length; offset += width) {
        const address = (base + offset) % this.addressSpace;
        const addressHex = address.toString(16).toUpperCase().padStart(row.addressHex.length, '0');
        const bytes = row.bytes.slice(offset, offset + width);
        const ascii = row.ascii.slice(offset, offset + width);
        const pc = this.pcAddress == null ? -1 : (this.pcAddress - address + this.addressSpace) % this.addressSpace;
        const marker = pc >= 0 && pc < bytes.length ? '>>' : '  ';
        const hex = bytes.map((byte: Unsafe, idx: number) => {
          const classes = [];
          if (idx === pc) classes.push('pc-byte');
          if (byte.changed) classes.push('changed-byte');
          if (byte.accessType === 'read') classes.push('byte-read');
          if (byte.accessType === 'write') classes.push('byte-write');
          const value = classes.length ? html`<span class=${classes.join(' ')}>${byte.hex}</span>` : byte.hex;
          return html`${idx ? ' ' : ''}${value}`;
        });
        lines.push(html`${lines.length ? '\n' : ''}${marker} ${addressHex}: ${hex}  ${ascii}`);
      }
    }
    return lines;
  }

  renderDisasmLines() {
    if (!Array.isArray(this.disasmLines) || this.disasmLines.length === 0
        || typeof this.disasmLines[0] === 'string') {
      const marker = this.disasmText.match(/^>>[^\n]*/m);
      if (!marker || marker.index == null) return this.disasmText;
      return html`${this.disasmText.slice(0, marker.index)}<span class="asm-marker">${marker[0]}</span>${this.disasmText.slice(marker.index + marker[0].length)}`;
    }
    const last = this.disasmLines.length - 1;
    // Regex splits assembly lines into address prefix and instruction.
    // Format: "XX ADDR: HEXFIELD  mnemonic operands"
    // The hex field is always 8 chars (padEnd). We match up through the
    // double-space separator, then capture the mnemonic + operands.
    const asmRe = /^((?:>>| {2}) [0-9A-F]+: .{8}  )(.+)$/;
    return this.disasmLines.map((line: Unsafe, i: Unsafe) => {
      const nl = i < last ? '\n' : '';
      if (line.type === 'fn') {
        return html`<span class="src-fn">${line.text}</span>${nl}`;
      }
      if (line.type === 'src') {
        return html`<span class="src-line">${line.text}</span>${nl}`;
      }
      const m = asmRe.exec(line.text);
      if (m) {
        const prefixCls = line.text.startsWith('>>') ? 'asm-marker' : 'asm-prefix';
        const instrCls = line.category ? `asm-${line.category}` : '';
        return html`<span class="${prefixCls}">${m[1]}</span><span class="${instrCls}">${m[2]}</span>${nl}`;
      }
      return html`${line.text}${nl}`;
    });
  }

  render() {
    return html`
      <div class="memory-split">
        <section>
          <h3 id="hexTitle">Hex dump</h3>
          <pre id="memoryDumpPre" tabindex="0" aria-labelledby="hexTitle">${this.renderDumpRows()}</pre>
        </section>
        <section>
          <h3 id="disasmTitle">${this.sourceFile ? 'Source · ' + this.sourceFile : 'Disassembly'}</h3>
          <pre id="memoryDisasmPre" tabindex="0" aria-labelledby="disasmTitle">${this.renderDisasmLines()}</pre>
        </section>
      </div>
    `;
  }
}

if (!customElements.get('rhdl-memory-view')) {
  customElements.define('rhdl-memory-view', RhdlMemoryView);
}

export function renderMemoryPanel(dom: Unsafe, viewModel: Unsafe) {
  if (!dom) {
    return;
  }

  if (dom.memoryFollowPc) {
    dom.memoryFollowPc.disabled = !!viewModel.followDisabled;
    dom.memoryFollowPc.checked = !!viewModel.followChecked;
  }

  if (dom.memoryShowSource) {
    dom.memoryShowSource.disabled = !!viewModel.showSourceDisabled;
    dom.memoryShowSource.checked = !!viewModel.showSourceChecked;
  }

  const element = dom.memoryDump;
  if (element && typeof element.setViewModel === 'function') {
    element.setViewModel(viewModel);
  }
}
