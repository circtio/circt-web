import { html, nothing, render } from 'lit';
import { repeat } from 'lit/directives/repeat.js';
import { displayAddress, hex, type ProgramMap } from '../lib/program_map';
import type { ProgramImage } from '../assembler';

const byId = (id: string) => document.getElementById(id)!;
const sourceHeight = 22;
const mapHeight = 27;
const bytesHeight = 22;
const perRow = 8;

// Highlight a small set of assembly tokens. Only text nodes receive source
// data, including comments, quoted strings and user-defined labels.
function tokens(line: string, arch: string) {
  const out = [];
  const comments = arch === 'sparc64' ? ';!#' : arch === 'rv32' ? ';#' : ';';
  let start = 0;
  let first = true;
  const pattern = /"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|[;!#]|[.$%\w]+:?/g;
  for (const match of line.matchAll(pattern)) {
    const word = match[0];
    out.push(line.slice(start, match.index));
    if (comments.includes(word)) {
      out.push(html`<i class="tok-comment">${line.slice(match.index)}</i>`);
      return out;
    }
    const label = word.endsWith(':');
    const kind = label ? 'label' : /^['"]/.test(word) ? 'string' : first ? 'op'
      : /^(?:\$|\d|%[01])/.test(word) ? 'number'
      : /^(?:[abcd][lhx]|[sd]i|[dcse]s|[sb]p|[axy]|hl|bc|de|sp|zero|ra|[tasx]\d+|%\w+)$/i.test(word) ? 'register' : 'name';
    if (!label) first = false;
    out.push(html`<i class=${'tok-' + kind}>${word}</i>`);
    start = match.index! + word.length;
  }
  out.push(line.slice(start));
  return out;
}

function windowOf(host: HTMLElement, count: number, height: number) {
  const length = Math.ceil(host.clientHeight / height) + 24;
  const from = Math.max(0, Math.min(count - length, Math.floor(host.scrollTop / height) - 12));
  const to = Math.min(count, from + length);
  const space = (n: number) => html`<div style=${'height:' + n * height + 'px'}></div>`;
  return { from, to, before: space(from), after: space(Math.max(0, count - to)) };
}

function reveal(host: HTMLElement, index: number, height: number, center = false) {
  const top = index * height;
  if (center || top < host.scrollTop || top + height + 16 > host.scrollTop + host.clientHeight) {
    host.scrollTop = Math.max(0, top - Math.floor(host.clientHeight * .42));
  }
}

export class ProgramListing {
  readonly source = byId('programSource') as HTMLTextAreaElement;
  private gutter = byId('programGutter');
  private ink = byId('programInk');
  private mappings = byId('programMap');
  private bytes = byId('programBytes');
  private rows: string[] = [];
  private map?: ProgramMap;
  private stops = new Set<number>();
  private pcs: number[] = [];
  private active = new Set<number>();
  private raw?: Uint8Array;
  private arch = '';
  private painted = '';
  private revision = 0;

  constructor(signal: AbortSignal, private stop: (line: number) => void) {
    this.source.addEventListener('scroll', this.code, { signal });
    this.mappings.addEventListener('scroll', this.table, { signal });
    this.bytes.addEventListener('scroll', this.binary, { signal });
    // Don't move a pointer target between mouse-down and click. A gutter
    // click should also leave the source caret ready for the next edit.
    this.gutter.addEventListener('mousedown', event => {
      if (event.button === 0) event.preventDefault();
    }, { signal });
    // Keep keyboard focus on the line when moving through the gutter.
    this.gutter.addEventListener('focusin', event => {
      const n = Number((event.target as HTMLElement).dataset.line);
      if (n) this.revealLine(n, false);
    }, { signal });
    this.gutter.addEventListener('wheel', event => {
      this.source.scrollTop += event.deltaY;
      event.preventDefault();
    }, { signal, passive: false });
    const resize = new ResizeObserver(() => this.refresh());
    for (const el of [this.source, this.mappings, this.bytes]) resize.observe(el);
    signal.addEventListener('abort', () => resize.disconnect(), { once: true });
  }

  // Toggling a stop must preserve the sampled RAM, current line and scroll position.
  updateStops(stops: Set<number>) {
    this.stops = stops;
    this.revision++;
    this.code();
  }

  show(lines: string[], arch: string, stops: Set<number>, map?: ProgramMap) {
    this.stops = stops;
    this.revision++;
    this.map = map;
    this.rows = lines;
    this.arch = arch;
    this.pcs = [];
    this.active.clear();
    this.raw = undefined;
    this.refresh();
  }

  refresh() {
    this.code();
    this.table();
    this.binary();
  }

  get current() { return this.active.values().next().value; }

  position(pcs: number[], follow: boolean, force = false) {
    if (!this.map || !force && this.pcs.length === pcs.length && pcs.every((pc, i) => pc === this.pcs[i])) return;
    this.pcs = pcs;
    this.active = new Set(pcs.map(pc => this.map!.index(pc)).filter(i => i !== -1));
    const row = this.current;
    if (row != null && follow) {
      this.revealLine(this.map.image.rows[row].line, force);
      reveal(this.mappings, row, mapHeight, force);
      reveal(this.bytes, Math.floor(this.map.image.rows[row].offset / perRow), bytesHeight, force);
    }
    this.refresh();
  }

  revealLine(line: number, center = true) {
    reveal(this.source, line - 1, sourceHeight, center);
    this.code();
  }

  memory(raw: Uint8Array) {
    if (!this.map || raw.length !== this.map.image.bytes.length) return;
    if (this.raw && !raw.some((b, i) => this.raw![i] !== b)) return;
    this.raw = raw;
    this.binary();
  }

  private code = () => {
    const w = windowOf(this.source, this.rows.length, sourceHeight);
    const key = [this.revision, w.from, w.to, ...this.active].join('/');
    if (this.painted !== key) {
      this.painted = key;
      const visible = this.rows.slice(w.from, w.to);
      const current = new Set([...this.active].map(i => this.map?.image.rows[i].line));
      const color = (n: number) => current.has(n) ? 'step' : nothing;
      render(html`${w.before}${repeat(visible, (_, i) => w.from + i, (_, i) => {
        const n = w.from + i + 1;
        const enabled = this.map?.lines.has(n);
        const set = this.stops.has(n);
        const label = enabled ? (set ? 'Remove breakpoint' : 'Set breakpoint') + ' on line ' + n : 'Line ' + n;
        return html`<button data-line=${n} aria-pressed=${String(set)} aria-current=${color(n)} type="button"
          aria-label=${label} title=${label} ?disabled=${!enabled} @click=${() => this.stop(n)}>${n}</button>`;
      })}${w.after}`, this.gutter);
      render(html`${w.before}${visible.map((line, i) =>
        html`<div aria-current=${color(w.from + i + 1)}>${tokens(line, this.arch)}</div>`)}${w.after}`, this.ink);
    }
    this.gutter.scrollTop = this.ink.scrollTop = this.source.scrollTop;
    this.ink.scrollLeft = this.source.scrollLeft;
  };

  private table = () => {
    const image = this.map?.image;
    if (!image) {
      render(html`<p>Build to map instructions to source lines.</p>`, this.mappings);
      return;
    }
    const w = windowOf(this.mappings, image.rows.length, mapHeight);
    render(html`${w.before}${repeat(image.rows.slice(w.from, w.to), row => row.offset, (row, i) => {
      const data = image.bytes.subarray(row.offset, row.offset + Math.min(row.size, 16));
      const code = [...data].map(b => hex(b)).join(' ') + (row.size > data.length ? ' …' : '');
      return html`<button class="map-columns" type="button" data-line=${row.line} data-kind=${row.kind}
        title=${'Go to line ' + row.line + ' · ' + code} @click=${() => this.revealLine(row.line)}
        aria-current=${this.active.has(w.from + i) ? 'step' : nothing}>
        <span>${row.line}</span><span>${displayAddress(image, row.address)}</span><span>${code}</span></button>`;
    })}${w.after}`, this.mappings);
  };

  private binary = () => {
    const image = this.map?.image;
    if (!image) {
      render(html`<p>Build to preview the binary.</p>`, this.bytes);
      return;
    }
    const data = this.raw ?? image.bytes;
    const w = windowOf(this.bytes, Math.ceil(data.length / perRow), bytesHeight);
    const code = [...this.active].map(i => image.rows[i]);
    const rows = Array.from({ length: w.to - w.from }, (_, i) => (w.from + i) * perRow);
    render(html`${w.before}${rows.map(offset => html`<div class="byte-row">
      <span>${displayAddress(image, image.address + offset)}</span>
      ${Array.from(data.subarray(offset, offset + perRow), (value, i) => {
        const n = offset + i;
        const executing = code.some(r => n >= r.offset && n < r.offset + r.size);
        const changed = data[n] !== image.bytes[n];
        return html`<span ?data-modified=${changed} aria-current=${executing ? 'step' : nothing}
          title=${byteTitle(image, n, changed)}>${hex(value)}</span>`;
      })}
    </div>`)}${w.after}`, this.bytes);
  };
}

function byteTitle(image: ProgramImage, offset: number, changed: boolean) {
  const address = displayAddress(image, image.address + offset);
  return changed ? address + ' · originally ' + hex(image.bytes[offset]) : address;
}
