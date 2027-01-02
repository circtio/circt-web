export const HISTORY_STYLE = String.raw`
  #processorDisplay {
    position: absolute; inset: 0; overflow: auto; container-type: size; scrollbar-width: thin;
    background: #080f19; color: #f3f7fc;
  }
  .history-system {
    --surface: #121e2d; --edge: #2a3b4d; --faint: #98aec6; --cyan: #77dfee;
    --glow: #7ce6c0; --gold: #ffca78; --purple: #c2acff;
    --pad: clamp(9px, 3.4cqw, 19px); --gap: clamp(5px, 1.8cqh, 12px);
    position: relative; box-sizing: border-box; display: flex; flex-direction: column; gap: var(--gap);
    padding: clamp(8px, 2.3cqh, 18px) var(--pad); min-width: 0; height: 100%;
    font: 500 clamp(11px, 2.7cqw, 13px)/1.35 var(--ui); letter-spacing: normal;
    color: var(--faint); font-variant-numeric: tabular-nums;
  }
  .history-system * { box-sizing: border-box; }
  .history-system > * { flex-shrink: 0; }
  .history-system button, .history-system a, .history-system summary {
    min-width: 0; width: auto; height: auto; margin: 0; padding: 5px 8px; border-radius: 5px;
    background: var(--surface); color: #d8e9fb; border: 1px solid var(--edge); box-shadow: none;
    font: 600 1em/1.25 var(--ui); text-transform: none; text-decoration: none; cursor: pointer;
    white-space: nowrap; display: inline-flex; align-items: center; justify-content: center;
  }
  .history-system :is(button, a, summary):hover { border-color: var(--cyan); color: white; }
  .history-system :is(button, a, summary, canvas):focus-visible { outline: 2px solid var(--gold); outline-offset: 2px; }
  .history-system button:disabled { opacity: .47; cursor: default; }
  .history-system :is(button:active, button[aria-pressed=true]) { background: var(--cyan); color: #081420; }
  .hist-heading, .hist-toolbar, .hist-stats, .agc-registers, .cray-chart > div, .nibble-view > div,
  .teletype > div, .fm-scope > div, .calc-label, .calc-tape, .altair-top, .switch-heading {
    display: flex; align-items: center; justify-content: space-between; gap: .5em; min-width: 0;
  }
  .hist-heading { font: 600 .96em/1.3 var(--mono); color: #c2d1e3; }
  .hist-heading strong { white-space: nowrap; color: var(--faint); font: 600 .96em var(--ui); }
  .hist-heading strong::before {
    content: ''; display: inline-block; width: 6px; height: 6px;
    border-radius: 50%; margin-right: 5px; background: currentColor;
  }
  .hist-heading .live { color: var(--glow); }
  .history-system:is([data-status=failed], [data-status=timeout]) .hist-heading strong, .hist-error { color: #ffaf93; }
  .hist-stage {
    display: flex; flex: 1 0 auto; flex-direction: column; justify-content: center;
    gap: var(--gap); min-width: 0;
  }
  .hist-stats { padding: .6em 0 0; border-top: 1px solid var(--edge); }
  .hist-stats > div { flex: 1; font-size: .94em; }
  .hist-stats > div:last-child { text-align: right; }
  .hist-stats > div:nth-child(2) { text-align: center; }
  .hist-stats strong { display: block; color: #f0f6ff; font: 600 1.18em/1.45 var(--mono); }
  .hist-toolbar { justify-content: start; flex-wrap: wrap; gap: 4px; font-size: .95em; }
  .hist-toolbar :is(a,button,summary) { min-height: 29px; padding: 4px clamp(5px, 1.7cqw, 10px); }
  .hist-toolbar a, .hist-toolbar details summary { color: var(--cyan); border-color: transparent; background: none; }
  .hist-toolbar details { margin-left: auto; }
  .hist-toolbar summary { list-style: none; color: var(--faint); }
  .hist-toolbar summary::after { content: ' ▴'; padding-left: .35em; }
  .hist-toolbar details[open] summary::after { content: ' ▾'; }
  .hist-toolbar .hist-run { color: #06222c; background: var(--cyan); border-color: transparent; min-width: 56px; }
  .hist-toolbar .hist-run:hover { background: #baf7ff; color: #06222c; }
  .hist-note {
    position: absolute; inset: auto var(--pad) 54px; z-index: 2; border: 1px solid #516988;
    border-radius: 7px; padding: 1em; font-size: 1.08em; line-height: 1.5;
    background: #172538; color: #dce8f8; box-shadow: 0 4px 16px #0009;
  }
  .history-system small { font-size: .93em; line-height: 1.35; }
  .hist-stage:has(.hist-video) { flex: 1 0 195px; }
  .hist-video {
    position: relative; width: 100%; flex: 1 0 110px; container-type: size;
    display: grid; place-items: center; background: #03080e; border-radius: 6px; overflow: hidden;
  }
  .hist-video canvas {
    height: auto; width: min(100cqw, calc(100cqh * 4 / 3));
    aspect-ratio: 4 / 3; outline-offset: -2px !important; image-rendering: pixelated;
  }
  .history-system[data-machine=pdp1] canvas {
    width: min(100cqw, 100cqh); aspect-ratio: 1; border-radius: 12%; image-rendering: auto;
  }
  .hist-boot {
    position: absolute; bottom: 8%; padding: .7em 1em; width: min(90%, 270px); text-align: center;
    border-radius: 6px; background: #091321eb; color: #ebf4ff; pointer-events: none; font-size: .95em;
  }
  .hist-boot progress { width: 100%; accent-color: var(--glow); display: block; margin-top: 5px; height: 5px; }
  .hist-pad { display: flex; justify-content: center; gap: clamp(3px, 1.2cqw, 7px); }
  .hist-pad button {
    touch-action: none; user-select: none; min-height: 36px; flex: 1; max-width: 80px; padding: 4px;
    border-radius: 7px; box-shadow: inset 0 -2px 0 #040913; font: 600 1em var(--ui);
  }
  .hist-pad button:nth-child(-n+2), .hist-pad [data-control=Up], .hist-pad [data-control=Down] { font: 500 1.55em var(--ui); }
  .hist-pad button[aria-pressed=true] { box-shadow: none; }
  .hist-hint { font-size: .93em; color: #b5c9df; text-align: center; overflow-wrap: anywhere; }

  /* Instrument readouts. */
  .agc-panel, .cray-chart, .nibble-view, .fm-scope, .altair {
    display: grid; min-width: 0; gap: clamp(8px, 2.2cqh, 18px);
  }
  .agc-registers { text-align: center; }
  .agc-registers strong {
    display: block; padding-top: 2px; color: var(--glow);
    font: 500 clamp(14px, 4.9cqw, 25px)/1.2 var(--mono); text-shadow: 0 0 8px #39bb8f65;
  }
  .agc-timing { display: grid; grid-template-columns: repeat(12, 1fr); gap: 2px; }
  .agc-timing span { padding: 6px 0; background: #1a293b; border-radius: 3px; font: 500 .94em var(--mono); text-align: center; }
  .agc-timing .lit { background: var(--gold); color: #482409; }
  .agc-panel table { width: 100%; text-align: right; border-collapse: collapse; font: 500 1em var(--mono); color: #b4cadf; }
  .agc-panel :is(th,td) { padding: clamp(2px, .58cqh, 6px) 4px; font-size: inherit; border: 0; }
  .agc-panel th { font: 500 .95em var(--ui); color: var(--faint); }
  .agc-panel tbody tr:first-child { background: var(--surface); color: var(--gold); }
  .agc-panel :is(th,td):first-child { text-align: left; }
  .cray-chart > div, .fm-scope > div { font-family: var(--mono); }
  .cray-chart > div:first-child, .fm-scope > div:first-child { color: var(--glow); }
  .cray-chart > div:first-child span:last-child, .fm-scope > div:first-child span:last-child { color: var(--gold); }
  .cray-chart .cray-lanes, .fm-scope .scope-grid {
    min-height: 138px; height: calc(100cqh - 268px); width: 100%; gap: 1px; position: relative;
    background-image: linear-gradient(#6981a02e 1px,transparent 1px), linear-gradient(90deg,#6981a025 1px, transparent 1px);
    background-size: 100% 25%, 12.5% 100%; border-bottom: 1px solid var(--edge);
  }
  .cray-lanes > div { position: relative; height: 100%; flex: 1; }
  .cray-lanes span, .cray-lanes i { position: absolute; inset: auto 0 0; background: var(--gold); }
  .cray-lanes i { background: var(--glow); }
  .cray-chart strong { font: 600 1.45em var(--mono); color: white; }
  .cray-axis, .scope-axis { margin-top: -5px; font-size: .88em; }
  .scope-grid canvas { position: absolute; inset: 0; width: 100%; height: 100%; }
  .fm-scope button { color: var(--glow); }
  .nibble-view strong { color: #e1f0ff; }
  .nibble-view .nibbles { display: grid; grid-template-columns: repeat(4, 1fr); gap: .45em; text-align: center; }
  .nibbles > div { position: relative; padding: .45em 0; background: var(--surface); border-radius: 5px; font-family: var(--mono); }
  .nibbles .written strong { color: var(--glow); }
  .nibbles strong { display: block; font-size: clamp(16px, 4.6cqh, 26px); line-height: 1.3; }
  .nibbles small, .nibbles b { font-size: .78em; position: absolute; left: .45em; top: .35em; }
  .nibble-view b { color: var(--gold); }
  .nibbles b { left: auto; right: .45em; }
  .teletype { text-align: center; border-radius: 7px; padding: .9em; background: #061413; }
  .teletype > div { font: .92em var(--mono); color: #90cab0; }
  .history-system pre {
    margin: 0; white-space: pre; color: #8ee5b6; text-shadow: 0 0 5px #06f9854d;
    font: 600 min(5.2cqw, max(12px, calc((100cqh - 194px) / 17.6)))/1.07 var(--mono);
  }
  .teletype pre { margin: 5px auto; text-align: left; width: 16ch; min-height: 17.12em; }

  /* Calculator and front-panel controls. */
  .hist-stage:has(.calculator) { flex: 1 0 294px; }
  .calculator {
    display: grid; justify-items: center; gap: .55em; height: 100%; max-height: 506px;
    grid-template-rows: minmax(0, 1fr) auto;
  }
  .calc-body {
    background: #29333d; border: 1px solid #59646e; border-radius: 9px;
    box-shadow: inset 0 1px #7b858f, inset 0 -3px #1a232e;
    width: min(100%, 314px); padding: clamp(7px, 1.65cqh, 14px);
    display: grid; gap: clamp(3px, calc(2cqh - 6px), 8px);
    grid-template-rows: auto auto repeat(8, minmax(0, 1fr));
  }
  .calc-body:focus-visible {
    outline: 2px solid var(--cyan); outline-offset: 3px;
  }
  .calc-label { font: 700 .86em var(--ui); color: #f1e5ce; letter-spacing: .13em; }
  .calc-label span:last-child { color: #96a6b9; }
  .calculator output {
    display: block; text-align: right; border: 1px solid #080b0e; border-radius: 4px;
    font: 600 clamp(16px, 5.9cqw, 23px)/1.45 var(--mono); color: #ff634e;
    background: #240e13; padding: .15em .4em; white-space: pre; min-height: 1.7em;
    text-shadow: 0 0 7px #f93420ac; box-shadow: inset 0 3px 5px #05080b;
  }
  .calc-row { display: flex; gap: clamp(4px, 1.4cqw, 8px); }
  .calc-row button {
    flex: 1; min-height: 0; padding: 2px 0 4px;
    color: #f6f7f9; font-size: 1.04em; background: #14202d; border-radius: 4px; border: 0;
    box-shadow: inset 0 1px #64707a, inset 0 -3px #0a0e15, 0 1px 1px #141820; touch-action: manipulation;
  }
  .calc-row button:is(:hover,.recent) { box-shadow: inset 0 0 0 2px var(--gold); }
  .calc-row.row-0 button:last-child { background: #a14137; }
  .calc-row.row-3 button:first-child { flex: 2.14; color: #18190e; background: #e6c280; }
  .calc-row:nth-child(n+7) button:not(:first-child) {
    color: #151f29; background: #d2dadb; box-shadow: inset 0 -3px #86939c; font-size: 1.14em;
  }
  .calc-row:nth-child(n+7) button:not(:first-child):is(:hover,.recent) { background: var(--gold); }
  .calc-row button:active { transform: translateY(1px); }
  .calc-tape { font: .95em var(--mono); color: #889db6; gap: .88em; }
  .calc-tape span.lit { color: var(--gold); }
  .altair {
    --red: #ff6343; gap: clamp(5px, calc(4.5cqh - 14px), 20px);
    padding: clamp(7px, 2.8cqw, 16px); border: 1px solid #314764; border-radius: 8px;
    background: linear-gradient(#183353, #11233b); color: #cdddeb;
  }
  .altair-top > div { flex: 1; min-width: 0; }
  .altair-top label, .switch-heading { display: block; font: 600 .92em var(--mono); color: #ddedfc; }
  .altair-top label { text-transform: uppercase; }
  .altair-top pre {
    font: clamp(10px, 3cqw, 14px)/1.1 var(--mono); background: #0b171d; text-align: left;
    border-radius: 4px; border: 1px solid #495d70; padding: .6em; width: 11ch; height: 7em; overflow: hidden;
  }
  .altair .lamps { display: flex; gap: 3px; padding: .5em 0 1em; }
  .lamps i { width: 100%; max-width: 14px; aspect-ratio: 1; border-radius: 50%; background: #461f29; border: 1px solid #06101a; }
  .lamps i:nth-child(9) { margin-left: .36em; }
  .lamps .lit { background: var(--red); box-shadow: 0 0 6px #e63917; }
  .altair .switch-heading { display: flex; margin-bottom: -.3em; text-transform: uppercase; }
  .alt-switch { display: grid; grid-template-columns: repeat(16, minmax(0,1fr)); gap: 2px; }
  .alt-switch button {
    display: grid; grid-template-rows: 2.7em auto; width: 100%; padding: 2px 0; border: 0;
    font: .92em var(--mono); border-radius: 3px; background: #0a192b;
  }
  .alt-switch i { height: 1.3em; width: min(2.2cqw, 11px); border-radius: 2px; align-self: end; background: #c6d1d9;
    box-shadow: inset 0 -3px #8294a7; margin: 0 auto .18em; }
  .alt-switch button:nth-child(6n+1) i, .alt-switch button:nth-child(6n+2) i, .alt-switch button:nth-child(6n+3) i {
    background: #f09561; box-shadow: inset 0 -3px #b25430;
  }
  .alt-switch button[aria-pressed=true] { background: #415e7e; color: white; }
  .alt-switch [aria-pressed=true] i { align-self: start; }
  .alt-commands { display: grid; grid-template-columns: repeat(5,minmax(0,1fr)); gap: 3px; }
  .alt-commands button {
    background: #1c3e61; border-color: #406183; padding: .65em 1px; font-size: .97em;
  }
  .alt-commands button:last-child { grid-column: span 2; }
  @container (height < 485px) {
    /* Fit the taller instruments by tightening spacing, keeping labels and switches full size. */
    .history-system:has(.altair, .agc-panel, .calculator) { --gap: 5px; padding-block: 6px; }
    .agc-panel { gap: 6px; }
    .calc-body { gap: 2px; }
    .altair { padding-block: 7px; }
    .altair .lamps { padding: .35em 0; }
  }
  @container (width < 338px) {
    .history-system { --pad: 8px; --gap: 6px; }
    .hist-toolbar { gap: 1px; }
    .hist-toolbar .hist-run { min-width: 42px; }
    .hist-pad button { min-height: 32px; padding: 2px; }
    .altair-top label, .altair small { font-size: .84em; }
    .altair .lamps { gap: 1px; }
    .alt-commands { grid-template-columns: repeat(3,minmax(0,1fr)); }
    .alt-commands button { padding: .5em 1px; }
    .alt-commands button:last-child { grid-column: auto; }
    .calc-body { padding: 7px; }
  }
  @container (height < 412px) {
    .history-system { --gap: 5px; padding-top: 6px; }
    .hist-stage:has(.calculator) { flex-basis: 278px; }
  }
`;
