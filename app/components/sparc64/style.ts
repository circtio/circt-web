export const SPARC_STYLE = String.raw`
  #sparcDisplay {
    position: absolute;
    inset: 0;
    container-type: size;
    color: #e4edf9;
    background: #070f1b;
  }
  .sp-board {
    --pad: clamp(10px, min(3cqw, 4cqh), 30px);
    display: grid;
    grid-template-rows: auto minmax(0, 1fr) auto;
    height: 100%;
    font: 500 clamp(11px, min(2cqw, 3.8cqh), 20px)/1.3 var(--ui);
    font-variant-numeric: tabular-nums;
  }
  .sp-board header, .sp-board footer, .sp-core > div {
    display: flex;
    align-items: center;
    gap: .65em;
  }
  .sp-board header, .sp-board footer {
    padding: calc(var(--pad) * .78) var(--pad);
  }
  .sp-board header span { margin-right: auto; font-weight: 600; }
  .sp-board header small, .sp-core span { color: #a2b4ce; font-size: .95em; font-weight: 450; }
  .sp-board header b, .sp-core strong { font: 500 1em var(--mono); }
  .sp-board header strong { color: #abbed6; padding-left: .75em; border-left: 1px solid #36455b; }
  .sp-board[data-status="passed"] header strong { color: #6befb8; }
  .sp-board[data-status="passed"] header strong::before { content: '✓ '; }
  .sp-board:is([data-status="failed"], [data-status="timeout"]) header strong { color: #ff91a1; }
  .sp-raster {
    display: grid;
    place-items: center;
    container-type: size;
    border-block: 1px solid #1c3048;
    background:
      linear-gradient(90deg, #182b404a 1px, transparent 1px) center / 6.25% 100%,
      linear-gradient(#182b404a 1px, transparent 1px) center / 100% 12.5%,
      radial-gradient(ellipse at center, #0d2035, #060d18 79%);
  }
  .sp-raster canvas {
    width: min(96cqw, 188cqh);
    height: auto;
    image-rendering: pixelated;
  }
  .sp-board footer { gap: 6%; }
  .sp-core { flex: 1; min-width: 0; }
  .sp-core i { background: var(--ink); width: .65em; height: .65em; border-radius: 2px; }
  .sp-core strong { color: var(--ink); margin-left: auto; }
  .sp-core progress {
    display: block;
    margin-top: .6em;
    height: .34em;
    width: 100%;
    appearance: none;
    border: 0;
    border-radius: .34em;
    overflow: hidden;
    background: #1b2c43;
  }
  .sp-core progress::-webkit-progress-bar { background: #1b2c43; }
  .sp-core progress::-webkit-progress-value { background: var(--ink); }
  .sp-core progress::-moz-progress-bar { background: var(--ink); }
  @container (max-width: 380px) {
    .sp-core span, .sp-board header small { display: none; }
  }
  @container (max-height: 185px) or (max-width: 275px) {
    .sp-board { --pad: 6px; font-size: 10px; }
    .sp-core > div { gap: .4em; }
    .sp-board footer { gap: 4%; }
  }
  @container (max-height: 126px) or (max-width: 210px) {
    .sp-board header b, .sp-core strong, .sp-core span { display: none; }
    .sp-board { --pad: 4px; font-size: 9px; }
  }
`;
