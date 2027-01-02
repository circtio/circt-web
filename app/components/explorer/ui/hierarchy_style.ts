import { css, html } from 'lit';

const paths = {
  tiles: 'M3 4h8v6H3z M14 4h7v6h-7z M3 13h8v7H3z M14 13h7v7h-7z',
  board: 'M3 4h18v13H3z M12 17v4 M8 21h8',
  logic: 'M3 4h7v6H3z M14 14h7v6h-7z M10 7h7v7 M7 10v7h7',
  code: 'M7 6l-5 6 5 6 M17 6l5 6-5 6 M14 3l-4 18',
  signals: 'M2 17h5V7h5v10h5V7h5',
  left: 'M15 6l-6 6 6 6', right: 'M9 6l6 6-6 6',
  up: 'M6 15l6-6 6 6', down: 'M6 9l6 6 6-6',
  close: 'M6 6l12 12M18 6 6 18',
  find: 'M15.5 15.5L21 21M10 3a7 7 0 1 0 .01 0Z'
};

export function icon(key: keyof typeof paths) {
  return html`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"
    stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d=${paths[key]}></path></svg>`;
}

export const panelStyles = css`
  :host {
    --sky: light-dark(#096e8e, #58d6ff);
    --lilac: light-dark(#653cc4, #b59bff);
    --pink: light-dark(#af275b, #ff92bc);
    --surface: color-mix(in srgb, var(--bg-1) 32%, var(--bg-0));
    min-width: 0;
    min-height: 0;
    font: 450 13px/1.4 var(--ui);
    color: var(--text);
  }
  :host([hidden]) { display: none !important; }
  *, *::before, *::after { box-sizing: border-box; }
  b, strong { font-weight: 600; }
  small, .dim { color: var(--muted); font-size: 11.5px; }
  .mono, input { font: 440 11.5px/1.42 var(--mono); }
  svg { flex: none; width: 15px; height: 15px; }
  button, input {
    border: 1px solid var(--line);
    border-radius: 6px;
    background: color-mix(in srgb, var(--bg-1), var(--bg-2));
    color: inherit;
    padding: 5px 9px;
    min-width: 0;
  }
  input { background: var(--bg-0); }
  button {
    display: inline-flex;
    justify-content: center;
    align-items: center;
    gap: 6px;
    font: 500 12px/1.4 var(--ui);
    min-height: 28px;
    cursor: pointer;
    white-space: nowrap;
  }
  button.icon { padding-inline: 6px; }
  button:hover:not(:disabled) { background: var(--hover); }
  button:disabled { opacity: .5; cursor: default; }
  button[aria-pressed=true] { color: var(--accent); border-color: var(--accent); }
  :focus-visible { outline: 2px solid var(--focus); outline-offset: -2px; }
  .row, .end, form { display: flex; align-items: center; gap: 7px; min-width: 0; }
  .end { margin-left: auto; }
  .bar, .pager { background: var(--bg-1); flex-wrap: wrap; padding: 7px 11px; }
  .bar { border-bottom: 1px solid var(--line); }
  .pager { border-top: 1px solid var(--line); color: var(--muted); font-size: 11.5px; }
  .pager button { font-size: 11.5px; padding: 4px 6px; min-height: 25px; }
`;

export const hierarchyStyles = css`
  :host {
    display: flex;
    flex-flow: column;
    container: hierarchy / size;
    height: 100%;
    min-height: min(520px, 65dvh);
    gap: 9px;
  }
  :host([compact]), :host([inset]) { min-height: 0; }
  .toolbar { flex-wrap: wrap; min-height: 31px; gap: 8px; padding-inline: 3px; }
  .switch { border: 0; background: none; padding: 5px; }
  .switch i { position: relative; width: 29px; height: 17px; border-radius: 12px; background: var(--border); }
  .switch i::before { content: ''; position: absolute; top: 3px; left: 3px; width: 11px; height: 11px; background: white; border-radius: 50%; }
  .switch[aria-checked=true] i { background: var(--primary); }
  .switch[aria-checked=true] i::before { left: 15px; }
  .hier-wrap { grid-template-rows: minmax(0,1fr); flex: 1; min-height: 0; display: grid; grid-template-columns: minmax(0,1fr); gap: 11px; }
  .with-reader { grid-template-columns: minmax(0,37fr) minmax(0,63fr); }
  /* The navigator shares the right column with the live display. When
     stacked, the panel opens scrolled to the selected line and its pager. */
  :host([inset]) .hier-wrap { margin-inline-end: calc(var(--inset-width) + 16px); }
  @container hierarchy (min-width: 761px) and (min-height: 480px) {
    :host([inset]) .with-reader { margin-inline-end: 0; grid-template-columns: minmax(0,1fr) clamp(280px,32%,438px); }
    :host([inset]) .with-reader .hier-box { order: 1; margin-block-end: var(--inset-height); }
  }
  @container hierarchy (max-width: 760px) or (max-height: 479px) {
    :host([inset]) .with-reader { display: flex; flex-direction: column-reverse; overflow: auto; }
    :host([inset]) .with-reader .hier-box { order: 1; flex: 1 0 165px; }
    :host([inset]) .with-reader rhdl-hierarchy-source { flex: 2 0 256px; }
  }
  @container hierarchy (max-width: 559px) or ((max-width: 760px) and (min-height: 480px)) {
    :host([inset]) .hier-wrap { margin-inline-end: 0; margin-block-end: var(--inset-height); overflow: auto; }
  }
  @container hierarchy (min-width: 560px) and (max-height: 270px) {
    :host([inset]) .toolbar { margin-inline-end: calc(var(--inset-width) + 16px); }
    :host([inset]) .meta { display: none; }
  }
  @container hierarchy (max-width: 559px) and (max-height: 479px) {
    :host([inset]) .hier-box { min-height: 180px; }
    :host([inset]) .hier-wrap { margin-block-end: calc(var(--inset-height) + 12px); }
    :host([inset]) .meta { display: none; }
  }
  .hier-box {
    container: blocks / inline-size;
    display: flex;
    flex-flow: column;
    min-width: 0;
    min-height: 0;
    overflow: hidden;
    background: var(--surface);
    border: 1px solid var(--line);
    border-radius: 8px;
  }
  :host([compact]) .hier-box { border-radius: 0 0 10px 10px; }
  .hierpath { min-height: 42px; flex: none; flex-wrap: nowrap; }
  .trail { gap: 5px; white-space: nowrap; overflow-x: auto; scrollbar-width: thin; }
  .trail .crumb { flex: none; white-space: nowrap; }
  .trail .crumb svg { display: none; }
  .hierpath small { white-space: nowrap; }
  .trail svg { width: 13px; height: 13px; color: var(--muted); }
  .crumb, .group-title, .all-link {
    border: 0; color: var(--accent); background: none; padding: 2px;
    font-size: inherit; min-height: 24px; white-space: normal; overflow-wrap: anywhere;
  }
  .hier-box > .pager { flex-wrap: nowrap; padding: 5px 8px; border-top: 0; border-bottom: 1px solid var(--line); }
  .hier-box > .pager input { flex: 1; padding: 4px 6px; }
  .hier-box > .pager span { white-space: nowrap; }
  .search input { flex: 1; font-size: 12px; }
  .blocks { flex: 1; min-height: 0; display: flex; flex-flow: column; gap: 8px; padding: 13px; overflow: auto; }
  .sheet, .devices, .chip-body, .side, .stages, .phase, .units, .mem-units, .pins {
    display: grid; flex: 1; gap: 9px; min-width: 0;
  }
  .sheet, .pins { grid-template-columns: repeat(4, minmax(0,1fr)); }
  .sheet.small { grid-template-columns: repeat(2, minmax(0,1fr)); }
  .sheet.medium, .devices, .phase { grid-template-columns: repeat(3, minmax(0,1fr)); }
  .sheet.single { grid-template-columns: minmax(0,1fr); }
  .block, .cluster {
    --tint: var(--accent);
    min-width: 0;
    color: var(--text);
    border: 1px solid color-mix(in srgb, var(--tint) 48%, var(--line));
    background: color-mix(in srgb, var(--tint) 8%, var(--bg-1));
    border-radius: 7px;
    text-align: left;
  }
  .violet { --tint: var(--lilac); }
  .green { --tint: var(--live); }
  .amber { --tint: var(--warn); }
  .cyan { --tint: var(--sky); }
  .pink { --tint: var(--pink); }
  .idle { --tint: var(--muted); color: var(--muted); }
  .block { display: flex; flex-flow: column; align-items: stretch; white-space: normal; padding: 9px 11px; gap: 5px; }
  .block:hover:not(:disabled), .block[aria-pressed=true] {
    background: color-mix(in srgb, var(--tint) 17%, var(--bg-1));
    border-color: var(--tint);
  }
  .block[aria-pressed=true] { color: var(--tint); box-shadow: inset 0 0 0 1px var(--tint); }
  .block .label { font-size: 13.5px; font-weight: 600; }
  .label, .sub { justify-content: space-between; overflow-wrap: anywhere; }
  .label svg, .device .sub { color: var(--tint); }
  .sub { color: var(--muted); font: 440 12px/1.35 var(--ui); }
  .sub .plot { width: 47%; height: 15px; }
  .plot.history {
    display: block; width: 100%; height: 15px; min-height: 5px; margin-top: auto;
    color: var(--tint, var(--accent));
    border-bottom: 1px solid color-mix(in srgb, currentColor 26%, transparent);
  }
  .hierpath .history { width: clamp(56px, 14%, 168px); margin: 0; }
  .block[data-active] { border-color: var(--tint); }
  .block[data-active] .label { color: var(--tint); }
  .chip-body .history, :host([compact]) .history { height: 10px; }
  .chip-body { grid-template-columns: minmax(0,73fr) minmax(0,27fr); grid-template-rows: 1fr minmax(55px,.19fr); gap: 11px; }
  .cluster { display: flex; flex-flow: column; padding: 6px 10px 10px; gap: 5px; background: color-mix(in srgb, var(--tint) 4%, var(--bg-1)); }
  .group-title { align-self: start; font-size: 13px; font-weight: 600; color: var(--tint); }
  .mem-units { grid-template-rows: repeat(4,1fr) auto; }
  .all-link { color: var(--tint); font-size: 12px; }
  .stages { grid-template-rows: 1fr 1fr 2.6fr 1fr; }
  .side, .wide { grid-column: 1/-1; }
  .side { grid-template-columns: repeat(2,minmax(0,1fr)); gap: 11px; }
  .units { grid-template-columns: repeat(4,minmax(0,1fr)); gap: 7px; }
  .selected-detail {
    flex-wrap: wrap; padding: 9px 12px; min-height: 50px;
    border-top: 1px solid var(--line); background: var(--bg-1);
  }
  .selected-name { flex: 1; overflow-wrap: anywhere; flex-wrap: wrap; }
  .selected-name .mono { color: var(--muted); }
  .selected-detail button { padding-inline: 8px; font-size: 11.5px; }
  .code-act { color: var(--accent); }
  .meta { font-size: 11px; color: var(--muted); padding-inline: 3px; }
  .meta svg { width: 14px; }
  .pin .label, .pin .value { font: 500 12px/1.35 var(--mono); }
  .pin .value { color: var(--tint); }
  .pin .sub { flex-wrap: wrap; }
  .pins { align-content: start; }
  .empty { color: var(--muted); margin: auto; }
  :host([compact]) .blocks { padding: 8px; }
  :host([compact]) .hierpath, :host([compact]) .selected-detail { min-height: 32px; padding: 5px 9px; }
  :host([compact]) .block { padding: 5px 8px; gap: 2px; }
  :host([compact]) .label { font-size: 12px; }
  @container hierarchy (max-width: 760px) {
    .with-reader { grid-template-columns: minmax(0,1fr); grid-template-rows: minmax(185px,.41fr) minmax(235px,.59fr); overflow: auto; }
    .toolbar small { display: none; }
    .with-reader .sheet.execution .sub { display: none; }
    .with-reader .block { padding-block: 3px; }
    .with-reader .selected-detail { min-height: 36px; padding-block: 4px; }
  }
  @container hierarchy (max-width: 510px) {
    .toolbar .action-label, .toolbar > svg { display: none; }
    .toolbar button { padding-inline: 6px; }
  }
  @container blocks (max-width: 810px) {
    .blocks { padding: 9px; }
    .block { padding: 7px 9px; gap: 4px; }
    .block .label { font-size: 12px; }
    .sub, .mono { font-size: 11px; }
    .sheet, .pins, .devices, .phase, .stages, .side, .units, .mem-units, .chip-body { gap: 6px; }
    .sheet, .pins { grid-template-columns: repeat(3,minmax(0,1fr)); }
    .sheet.execution { grid-template-columns: 1fr 1fr; }
    .cluster { padding: 3px 6px 6px; gap: 3px; }
    .group-title { font-size: 12px; }
    .selected-detail { padding: 6px 9px; }
  }
  @container blocks (max-width: 630px) {
    .chip-body .sub, .stages .sub, .chip-body .label svg, .stages .label svg { display: none; }
    .chip-body .block, .stages .block { padding: 4px 6px; }
    .chip-body .label, .stages .label, .group-title, .all-link { font-size: 11.5px; }
    .chip-body { grid-template-rows: 1fr minmax(29px,.17fr); }
    .stages { grid-template-rows: 1fr 1fr 3fr 1fr; }
    .group-title, .all-link { min-height: 20px; }
    .hierpath { padding: 5px 8px; min-height: 34px; }
    .trail { font-size: 12px; }
    .sub .plot { width: 34%; }
  }
  @container blocks (max-width: 510px) {
    .hierpath small, .selected-detail .action-label, .all-link svg { display: none; }
    .sheet, .sheet.medium, .pins, .units { grid-template-columns: repeat(2,minmax(0,1fr)); }
    .phase { grid-template-columns: minmax(0,27fr) minmax(0,31fr) minmax(0,42fr); }
    .chip-body .block, .phase .block { padding-inline: 4px; }
    .trail { gap: 3px; font-size: 11.5px; }
    .device { padding: 4px 5px; gap: 2px; }
    .device .label { font-size: 11.5px; }
    .device .label svg { display: none; }
    .device .sub { flex-direction: column; align-items: stretch; gap: 2px; }
    .device .sub .plot { width: 100%; height: 10px; }
  }
  @container blocks (max-width: 400px) {
    .chip-body { grid-template-columns: minmax(0,1fr); grid-template-rows: minmax(220px,1fr) auto auto; }
    .mem-units { grid-template-columns: repeat(2,minmax(0,1fr)); grid-template-rows: 1fr 1fr auto; }
    .all-link { grid-column: 1/-1; }
    .devices { gap: 4px; }
    .selected-detail .mono, .trail .crumb .root-name { display: none; }
    .trail .crumb svg { display: block; color: var(--accent); }
    .with-reader .sheet.execution { grid-template-columns: repeat(2, minmax(0,1fr)); }
    .with-reader .sheet { gap: 4px; }
    .with-reader .blocks { padding: 6px; }
  }
  /* Fit the execution stages and the memory subsystem in the short
     System panel. Taller panels retain the descriptions and live previews. */
  @container hierarchy (min-width: 425px) and (max-height: 620px) {
    :host([compact]) :is(.chip-body,.stages,.side,.phase,.units,.mem-units) { gap: var(--stage-gap,5px); }
    :host([compact]) .chip-body { grid-template-rows: 1fr minmax(auto,.12fr); }
    :host([compact]) .stages { grid-template-rows: 1fr 1fr 3fr 1fr; }
    :host([compact]) .units { grid-template-columns: repeat(4,minmax(0,1fr)); }
    :host([compact]) .cluster { padding: 2px 5px 4px; gap: 2px; }
    :host([compact]) :is(.chip-body,.stages) .block { min-height: 21px; padding: 2px 5px; }
    :host([compact]) :is(.group-title,.all-link) { min-height: 20px; padding-block: 0; font-size: 11.5px; }
  }
  @container hierarchy (max-height: 470px) {
    :host([compact]) :is(.chip-body,.stages) .sub { display: none; }
    /* Keep the extra plot inside the stage when several rows share a short panel. */
    :host([compact]) :is(.chip-body,.stages) .block:has(.history) { position: relative; padding-bottom: 6px; }
    :host([compact]) :is(.chip-body,.stages) .history {
      position: absolute; inset: auto 5px 1px; height: 6px; width: calc(100% - 10px);
    }
  }
  @container hierarchy (max-height: 400px) {
    :host([compact]) .hier-box { --stage-gap: 3px; }
    :host([compact]) :is(.hierpath,.selected-detail) { padding-block: 3px; }
    :host([compact]) .blocks { padding: 5px; }
    :host([compact]) :is(.chip-body,.stages) .label svg { display: none; }
  }
`;
