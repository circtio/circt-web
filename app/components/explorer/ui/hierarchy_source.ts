import { LitElement, css, html, nothing, type PropertyValues } from 'lit';
import { live } from 'lit/directives/live.js';
import { hierarchyInstance, hierarchySourceLine, hierarchySources, type HierarchySource, type SourceLanguage } from '../lib/hierarchy_source';
import type { ComponentNode, ExplorerStateLike } from '../lib/types';
import { panelStyles, icon } from './hierarchy_style';

const keywords = new Set(('module endmodule class def end do if else elsif then unless case when begin wire reg logic ' +
  'assign always always_comb always_ff always_latch posedge negedge parameter localparam function endfunction ' +
  'endcase entity port signal architecture of is process downto std_logic std_logic_vector instance input output ' +
  'inout sequential behavior clocked register').split(' '));
const symbols = /(\/\/.*|--.*|\/\*.*|^\s*\*.*|".*?"|\b\d+(?:'[bdho][0-9a-f_xz]+)?|`\w+|\b\w+\b)/gi;
const rubySymbols = /(#.*|".*?"|'.*?'|\b(?:0x[\da-f_]+|\d+)\b|:\w+|\b\w+\b)/gi;

function highlighted(line: string, language: SourceLanguage, names: string[]) {
  const ruby = language === 'Ruby';
  return line.split(ruby ? rubySymbols : symbols).map((token, i) => {
    if (i % 2 === 0 || !token) return token;
    const word = token.toLowerCase();
    const label = /^(?:\/\/|--|\/\*|\s*\*|#)/.test(token) ? 'comment'
      : names.includes(token) ? 'name' : /^(?:input|output|inout|in|out)$/.test(word) ? 'port'
      : keywords.has(word) ? 'keyword' : /^[\d"']/.test(token) ? 'literal' : /^[`:]/.test(token) ? 'symbol' : '';
    return label ? html`<span class=${label}>${token}</span>` : token;
  });
}

// Bound syntax highlighting work for large cores. The whole HDL remains
// accessible by line, and each page also supports native keyboard scrolling.
const PAGE = 96;

class HierarchySourcePanel extends LitElement {
  declare session: ExplorerStateLike;
  declare node: ComponentNode;
  declare target?: number | string;
  static properties = {
    session: { attribute: false }, node: { attribute: false }, target: { attribute: false }
  };

  static styles = [panelStyles, css`
    :host {
      display: grid; grid-template-rows: auto auto minmax(0,1fr) auto;
      background: var(--surface); border: 1px solid var(--line); border-radius: 8px; overflow: hidden;
      container: source / inline-size;
    }
    .bar { gap: 6px; }
    .bar button { font-size: 11.5px; color: var(--muted); min-height: 25px; padding: 4px 8px; }
    .bar button[aria-pressed=true] { color: var(--accent); }
    .bar .icon { background: none; border-color: transparent; padding: 4px; }
    .fileinfo { padding: 11px 12px; }
    .fileinfo .mono { overflow-wrap: anywhere; }
    .fileinfo .dim { color: var(--muted); margin-top: 3px; }
    .ports { color: var(--muted); font-size: 11px; white-space: nowrap; }
    .ports i { width: 6px; height: 6px; border-radius: 50%; background: var(--sky); }
    .ports i:last-of-type { background: var(--live); }
    .code { overflow: auto; overflow-anchor: none; scrollbar-gutter: stable; padding-block: 9px; font: 450 11.5px/1.55 var(--mono); }
    .code-line { display: grid; align-items: stretch; grid-template-columns: max(48px, 8ch) minmax(0,1fr); }
    .chosen { background: color-mix(in srgb, var(--warn) 11%, transparent); box-shadow: inset 2px 0 var(--warn); }
    .number {
      text-align: right; padding-right: 10px; color: var(--muted);
      user-select: none; border-right: 1px solid var(--line); cursor: pointer;
    }
    .line { white-space: pre-wrap; overflow-wrap: anywhere; padding-inline: 13px; tab-size: 4; }
    .chosen .number, .name { color: var(--warn); }
    .keyword { color: var(--lilac); }
    .port { color: var(--sky); }
    .comment { color: var(--muted); }
    .literal { color: var(--live); }
    .symbol { color: var(--pink); }
    .pager { min-height: 41px; }
    input { width: 6em; appearance: textfield; padding: 4px 6px; }
    input::-webkit-inner-spin-button { display: none; }
    @container source (max-width: 530px) {
      .bar { padding: 6px 8px; gap: 4px; }
      .bar button { padding-inline: 6px; }
      .ports, .bar > svg { display: none; }
      .code-line { grid-template-columns: max(35px, 7ch) minmax(0,1fr); }
      .line { padding-inline: 7px; }
      .number { padding-right: 6px; }
      .fileinfo { padding: 7px 9px; }
      .code { font-size: 11px; }
      .pager { padding: 6px; }
      .end, form { gap: 4px; }
    }
    @container source (max-width: 420px) {
      .pager .range { display: none; }
    }
    @container source (max-width: 340px) {
      .pager { gap: 4px; }
      .pager input { width: 4.5em; }
      .bar small { font-size: 10.5px; }
    }
  `];

  private definitions: HierarchySource[] = [];
  private language?: SourceLanguage;
  private instance: HierarchySource | null = null;
  private atInstance = false;
  private file!: HierarchySource;
  private lines: string[] = [];
  private line = 1;
  private start = 1;
  private jump = false;

  protected willUpdate(changed: PropertyValues<this>) {
    if (changed.has('node') || changed.has('target')) {
      this.definitions = hierarchySources(this.session, this.node);
      const file = this.definitions.find(f => f.language === this.language) ?? this.definitions[0];
      if (file) this.open(file, false, this.target);
    }
  }

  private open(file: HierarchySource, atInstance: boolean, target?: number | string) {
    if (!atInstance) {
      this.language = file.language;
      this.instance = hierarchyInstance(this.session, this.node, file.language);
    }
    this.atInstance = atInstance;
    if (file.text !== this.file?.text) {
      this.lines = file.text.split(/\r?\n/);
      if (this.lines.at(-1) === '') this.lines.pop();
    }
    this.file = file;
    this.goto(hierarchySourceLine(file, target));
  }

  private goto(line: number) {
    this.line = Math.max(1, Math.min(this.lines.length, line));
    this.start = this.line - (this.line - 1) % PAGE;
    this.jump = true;
    this.requestUpdate();
  }

  private resize = new ResizeObserver(() => this.revealLine());

  disconnectedCallback() {
    super.disconnectedCallback();
    this.resize.disconnect();
  }

  protected updated() {
    if (!this.jump) return;
    this.jump = false;
    const code = this.renderRoot.querySelector('.code');
    if (code) this.resize.observe(code);
    this.revealLine();
  }

  private revealLine() {
    const page = this.renderRoot.querySelector<HTMLElement>('.code');
    const target = page?.querySelector<HTMLElement>('.chosen');
    if (page && target && page.clientHeight) {
      const offset = Math.min(130, Math.floor(page.clientHeight * .26));
      page.scrollTop += target.getBoundingClientRect().top - page.getBoundingClientRect().top - offset;
    }
  }

  private submit(event: SubmitEvent) {
    event.preventDefault();
    const value = this.renderRoot.querySelector('input')!.valueAsNumber;
    if (Number.isInteger(value)) this.goto(value);
  }

  render() {
    if (!this.file) return nothing;
    const current = this.definitions.find(f => f.language === this.language)!;
    const stop = Math.min(this.start + PAGE - 1, this.lines.length);
    const ports = (direction: 'in' | 'out') => {
      const count = this.node.signals.filter(s => s.direction === direction || s.direction === direction + 'put').length;
      return count + ' ' + direction + (count === 1 ? 'put' : 'puts');
    };
    return html`
      <div class="bar row">
        ${icon('code')}<b>Source</b>
        ${this.definitions.length === 1 ? html`<small>${this.file.language}</small>` : this.definitions.map(file => html`
          <button aria-pressed=${file === current} @click=${() => this.open(file, false, this.target)}>${file.language}</button>`)}
        <div class="end">
          <button aria-pressed=${!this.atInstance} @click=${() => this.open(current, false)}>Definition</button>
          ${this.instance ? html`<button aria-pressed=${this.atInstance} @click=${() => this.open(this.instance!, true)}>Instance</button>` : nothing}
          <button class="icon" title="Close source" aria-label="Close source"
            @click=${() => this.dispatchEvent(new CustomEvent('dismiss'))}>${icon('close')}</button>
        </div>
      </div>
      <div class="bar fileinfo row">
        <div class="mono"><b>${this.node.name}</b>
          <div class="dim">${this.file.generated ? 'Generated · ' : this.file.reference ? 'Reference · ' : ''}${this.file.path}</div>
        </div>
        <div class="ports end"><i></i>${ports('in')} <i></i>${ports('out')}</div>
      </div>
      <div class="code" role="region" aria-label=${this.file.language + ' source'} tabindex="0">
        ${this.lines.slice(this.start - 1, stop).map((text, i) => {
          const line = this.start + i;
          return html`<div class=${line === this.line ? 'code-line chosen' : 'code-line'} data-line=${line}>
            <span class="number" @click=${() => this.goto(line)}>${line}</span>
            <span class="line">${highlighted(text, this.file.language, [this.node.name, current.name, String(this.target || '')])}</span>
          </div>`;
        })}
      </div>
      <div class="row pager">
        <form @submit=${this.submit}>
          <label>Line <input aria-label="Line number" type="number" min="1" max=${this.lines.length}
            .value=${live(String(this.line))} step="1" required></label><button>Go</button>
        </form>
        <div class="end"><span class="range">${this.start}–${stop} of</span><span>${this.lines.length}</span>
          <button aria-label="Previous source lines" ?disabled=${this.start <= 1}
            @click=${() => this.goto(this.start - PAGE)}>${icon('up')}</button>
          <button aria-label="Next source lines" ?disabled=${stop === this.lines.length}
            @click=${() => this.goto(stop + 1)}>${icon('down')}</button>
        </div>
      </div>`;
  }
}

if (!customElements.get('rhdl-hierarchy-source')) customElements.define('rhdl-hierarchy-source', HierarchySourcePanel);
