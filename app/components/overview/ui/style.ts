export const OVERVIEW_STYLE = String.raw`
  #componentTab.active { display: flex; flex-direction: column; }
  #componentTab > rhdl-hierarchy { flex: 1; width: 100%; min-width: 0; }
  #systemDiagramPanel { min-width: 0; }
  #systemDiagram { height: var(--panel-height); }
  .workspace-header { gap: clamp(8px, 1.15vw, 20px); }
  .workspace-brand { min-width: auto; }
  #runSpeed { flex: none; width: 88px; min-height: 35px; }
  #achievedSpeed { min-width: 9ch; font: 500 12px/1.5 var(--mono); color: var(--muted); text-align: right; }
  .viewer { position: relative; container-type: inline-size; --inset-width: min(260px, 44cqw); }
  .viewer-header, .view-actions, .view-actions button, .board-heading, .io-keyboard-panel, .io-toggle-row,
  .activity-toggle, .map-info, #exploreBlock, .metrics-title, .metric-label, .gallery-header, .inset-tools {
    display: flex;
    align-items: center;
    gap: 8px;
  }
  .viewer-header, .board-heading, .map-info, .metric-label, .gallery-header, .inset-tools {
    justify-content: space-between;
  }
  .view-actions { padding-right: var(--space); gap: 4px; }
  .view-actions button { gap: 6px; background: transparent; border-color: transparent; color: var(--muted); }
  .view-actions button:hover, .view-actions button[aria-pressed="true"] { color: var(--accent); background: var(--accent-bg); }
  #showDemos { color: var(--accent); }
  #ioTab {
    --violet: #b8a2ff;
    --sky: #73d5fa;
    --rose: #f897b6;
    --panel-height: clamp(396px, min(42cqw, calc(100dvh - 345px)), 690px);
    grid-template-columns: minmax(0, 1.12fr) minmax(0, 1fr);
    grid-auto-rows: max-content;
    align-content: start;
    color: var(--text);
  }
  body:not(.theme-shenzhen) #ioTab { --violet: #7542ca; --sky: #007396; --rose: #b12857; }
  #ioTab [hidden], .inset-tools { display: none; }
  .board-panel, .io-details {
    min-width: 0;
    border: 1px solid var(--line);
    border-radius: 12px;
    background: var(--bg-1);
  }
  .board-panel { overflow: hidden; }
  .board-heading {
    padding: 10px 16px;
    min-height: 50px;
    flex-wrap: wrap;
    border-bottom: 1px solid var(--line);
  }
  .board-panel h2 { font-weight: 600; font-size: 15px; }
  #ioTab #gameboyPanel { grid-column: auto; }
  @container (min-width: 841px) and (max-width: 1060px) {
    #ioTab[data-runner="gameboy"] { grid-template-columns: minmax(0,1fr); }
    #ioTab[data-runner="gameboy"] #systemMap { min-height: 420px; }
  }
  .io-display-panel, #systemMap {
    display: flex;
    flex-direction: column;
    min-height: var(--panel-height);
  }
  .io-display-panel { container-type: inline-size; }
  .io-toggle-row { flex-wrap: wrap; gap: 10px; }
  .io-toggle-row .toggle-pill { margin: 0; gap: 5px; font-size: 12px; }
  #ioTab:not([data-runner="apple2"]):not([data-runner="mos6502"]) .io-toggle-row,
  #ioTab:not([data-runner="apple2"]) .toggle-pill:has(#toggleSound),
  #ioTab[data-runner="generic"] :is(.io-keyboard-panel, #apple2TextScreen, #apple2HiresCanvas) { display: none; }
  .screen-bezel {
    container-type: size;
    flex: 1;
    display: grid;
    grid-template-columns: minmax(0,1fr);
    grid-template-rows: minmax(0,1fr);
    position: relative;
    overflow: hidden;
    background: #050c14;
  }
  .screen-bezel .hires-canvas, .screen-bezel .screen-output {
    position: absolute;
    inset: 0;
    height: 100%;
    width: 100%;
    min-height: 0;
    max-height: none;
    border: 0;
    border-radius: 0;
    background: #050c14;
    outline-offset: -3px;
  }
  .screen-bezel .screen-output {
    font: 440 clamp(10px, 1.87cqw, 15px)/1.25 var(--mono);
    /* Avoid rounding each of the 80 advances to a whole CSS pixel. */
    text-rendering: geometricPrecision;
    padding: 10px;
    scrollbar-width: thin;
  }
  #ioTab:is([data-runner="apple2"], [data-runner="mos6502"]) .screen-output {
    font-size: clamp(10px, min(calc((100cqw - 34px) / 24.5), calc((100cqh - 26px) / 30)), 21px);
    padding: 12px 16px;
  }
  #gliderZoom { padding: 4px 9px; font-size: 12px; min-height: 32px; }
  #gliderDetail:not([hidden]) {
    position: absolute;
    inset: 0;
    display: grid;
    place-items: center;
    pointer-events: none;
    background: #050c14;
  }
  #apple2TextScreen:focus-visible + #gliderDetail { outline: 2px solid var(--accent); outline-offset: -3px; }
  #gliderDetail > div {
    display: grid;
    width: min(96cqw, 134cqh);
    background:
      linear-gradient(#416587 0 0) var(--wrap-x) 0 / 1px 100% no-repeat,
      linear-gradient(#416587 0 0) 0 var(--wrap-y) / 100% 1px no-repeat;
    font: 700 min(3.2cqw, 4.4cqh)/1 var(--mono);
    color: #08222a;
  }
  #gliderDetail span {
    display: grid;
    place-items: center;
    min-width: 0;
    min-height: 0;
    margin: 1px;
    border-radius: 12%;
    background: #65ead0;
  }
  #gliderDetail span:empty { background: #102031; }
  @media (prefers-reduced-motion: no-preference) {
    #gliderDetail span:empty { transition: background-color .32s ease-out; }
  }
  #dosBoot { display: flex; align-items: center; color: var(--muted); font-size: 12px; }
  #dosBoot span { display: flex; align-items: center; gap: 6px; }
  #dosBoot span + span::before {
    content: ''; width: clamp(10px, 3cqw, 24px); height: 1px;
    background: var(--line); margin-left: 6px;
  }
  #dosBoot .done { color: var(--live); }
  #dosBoot .current { color: var(--sky); }
  #dosBoot :is(.done, .current)::before { background: currentColor; }
  @container (max-width: 414px) {
    #dosBoot span:not([aria-current="step"]), #dosBoot span + span::before { display: none; }
  }
  #ioTab:is([data-runner="ao486"], [data-runner="ao486_cpu"]) .hires-canvas {
    background: #000;
    padding: clamp(6px, 1.8cqw, 14px);
    aspect-ratio: 720 / 400;
    image-rendering: auto;
  }
  #dosStartup {
    position: absolute;
    inset: 0;
    display: grid;
    place-items: center;
    padding: 12px;
    pointer-events: none;
    color: #aabccd;
    font: 500 clamp(11px, 2.5cqw, 14px)/1.5 var(--ui);
    text-align: center;
  }
  #dosHardware {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 6px 16px;
    padding: 8px 14px;
    border-top: 1px solid var(--line);
    color: var(--muted);
    font-size: 11px;
  }
  #dosHardware span { display: flex; align-items: center; justify-content: space-between; }
  #dosHardware b { color: var(--text); font: 500 11px/1.4 var(--mono); }
  #dosHardware a { color: var(--sky); }
  #dosHardware span:last-child { justify-content: end; gap: 12px; }
  #dosWait {
    grid-column: 1 / -1;
    color: var(--sky);
    font: 500 12px/1.5 var(--ui);
    font-variant-numeric: tabular-nums;
  }
  @container (max-width: 485px) {
    #dosHardware { grid-template-columns: repeat(2, minmax(0, 1fr)); padding-inline: 10px; }
  }
  @container (max-width: 840px) {
    #ioTab:not(.is-inset) .io-display-panel:has(#dosHardware:not([hidden]) #dosWait) {
      min-height: calc(var(--panel-height) + 78px);
    }
  }
  #ioTab[data-runner="cpu"] .screen-output {
    font-size: min(calc((100cqw - 22px) / 50), calc((100cqh - 24px) / 30), 18px);
  }
  .io-keyboard-panel {
    min-height: 54px;
    padding: 9px 14px;
    font-size: 12px;
    color: var(--muted);
    border-top: 1px solid var(--line);
    gap: 7px;
  }
  .io-keyboard-panel .ui-icon { color: var(--muted); width: 18px; height: 18px; }
  #apple2KeyInput { width: 48px; text-align: center; }
  #apple2KeyStatus { margin-left: auto; font-size: 11px; white-space: nowrap; }
  #ioTab:is([data-runner="riscv"], [data-runner="riscv_linux"], [data-runner="riscv_pipeline"], [data-runner="ao486"], [data-runner="ao486_cpu"]) #apple2KeyStatus { display: none; }
  #ioTab:is([data-runner="riscv"], [data-runner="riscv_linux"], [data-runner="riscv_pipeline"], [data-runner="ao486"], [data-runner="ao486_cpu"]) #apple2KeyInput {
    flex: 1;
    min-width: 0;
    text-align: left;
  }
  .io-keyboard-panel button { font-size: 12px; }
  #portDisplay {
    position: absolute;
    inset: 0;
    padding: 6px 16px;
    overflow: auto;
    background: var(--bg-0);
    font: 12px/1.6 var(--mono);
    scrollbar-width: thin;
  }
  .port-list > div { display: grid; grid-template-columns: 4ch 1fr auto; gap: 10px; border-bottom: 1px solid var(--line); padding: 7px 0; }
  .port-list small { color: var(--muted); }
  .port-list span { overflow-wrap: anywhere; }
  .port-list b { color: var(--sky); }

  #systemMap { container-type: inline-size; }
  .activity-toggle { font-size: 12px; cursor: pointer; color: var(--text); min-height: 26px; }
  #sampleActivity {
    appearance: none;
    width: 29px;
    height: 17px;
    border-radius: 15px;
    display: grid;
    align-items: center;
    padding: 2px;
    background: var(--border);
    border: none;
  }
  #sampleActivity:checked { background: var(--primary); }
  #sampleActivity::before { content: ''; width: 13px; height: 13px; border-radius: 50%; background: white; }
  #sampleActivity:checked::before { justify-self: end; }
  .map-space {
    position: relative;
    flex: 1;
    min-height: 240px;
    background-color: var(--bg-0);
    background-image: radial-gradient(circle, color-mix(in srgb, var(--muted) 18%, transparent) 1px, transparent 1.2px);
    background-position: 50% 50%;
    background-size: 17px 17px;
  }
  .map-routes { position: absolute; inset: 0; width: 100%; height: 100%; fill: none; }
  #ioTab [data-block="cpu"] { --ink: var(--accent); }
  #ioTab [data-block="input"] { --ink: var(--warn); --x: 18%; --y: 25%; }
  #ioTab [data-block="memory"] { --ink: var(--violet); --x: 18%; --y: 75%; }
  #ioTab [data-block="display"] { --ink: var(--live); --x: 82%; --y: 25%; }
  #ioTab [data-block="sound"] { --ink: var(--rose); --x: 82%; --y: 75%; }
  #ioTab :is([data-block="bus"], [data-block="floppy"]) { --ink: var(--sky); --x: 82%; --y: 75%; }
  #ioTab[data-runner="sparc64"] [data-block="cpu"] { --x: 18%; --y: 25%; }
  #ioTab[data-runner="sparc64"] [data-block="cpu1"] { --ink: var(--violet); --x: 18%; --y: 75%; }
  #ioTab[data-runner="sparc64"] [data-block="bus"] { --x: 50%; --y: 50%; }
  #ioTab[data-runner="sparc64"] [data-block="memory"] { --ink: var(--warn); --x: 82%; --y: 75%; }
  #ioTab[data-runner="sparc64"] .io-keyboard-panel { display: none; }
  #sparcSource, #processorSource, #processorAssembly { font-size: 11px; color: var(--muted); }
  #sparcSource:hover, #processorSource:hover, #processorAssembly:hover { color: var(--accent); }
  #processorAssembly { margin-left: auto; }
  @container (max-width: 390px) {
    .board-heading:has(#processorSource:not([hidden])) { flex-wrap: wrap; gap: 6px; }
  }
  .map-wire, .map-pulse { stroke: var(--ink); vector-effect: non-scaling-stroke; stroke-linejoin: round; }
  .map-wire { stroke-width: 1.3; opacity: .42; }
  .map-pulse { stroke-width: 2.2; }
  .map-node {
    position: absolute;
    top: var(--y, 50%);
    left: var(--x, 50%);
    transform: translate(-50%,-50%);
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 4px;
    width: 25%;
    max-width: 166px;
    height: clamp(83px, 15cqw, 108px);
    line-height: 1.25;
    padding: 5px;
    border-radius: 9px;
    border-color: color-mix(in srgb, var(--ink) 40%, var(--line));
    background: color-mix(in srgb, var(--ink) 5%, var(--bg-1));
    color: var(--text);
    box-shadow: 0 2px 6px #060d1f14;
  }
  .generic-map .map-node { top: 50%; }
  .map-node:hover:not(:disabled), .map-node[aria-pressed="true"] {
    background: color-mix(in srgb, var(--ink) 12%, var(--bg-1));
    border-color: var(--ink);
    box-shadow: 0 0 0 3px color-mix(in srgb, var(--ink) 15%, transparent);
  }
  .map-node .ui-icon { width: 22px; height: 22px; color: var(--ink); stroke-width: 1.6; }
  .map-node strong { font-size: clamp(12px,2.45cqw,15px); font-weight: 610; letter-spacing: -.01em; }
  .map-node span {
    max-width: 100%;
    font: 500 clamp(10px,2.05cqw,13px)/1.4 var(--mono);
    color: var(--ink);
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .map-node.center-node {
    width: 23%;
    height: clamp(96px, 19cqw, 138px);
    max-width: 160px;
    border-radius: 7px;
    border-color: var(--accent);
    background-color: var(--accent-bg);
  }
  .map-node.center-node .ui-icon { width: 28px; height: 28px; }
  .map-node.center-node::before, .map-node.center-node::after {
    content: '';
    position: absolute;
    height: 6px;
    width: 72%;
    top: -7px;
    background: repeating-linear-gradient(to right, var(--border) 0 4px,transparent 4px 10px);
  }
  .map-node.center-node::after { top: 100%; margin-top: 1px; }
  .map-light {
    position: absolute;
    width: 6px;
    height: 6px;
    top: 9px;
    right: 9px;
    border-radius: 50%;
    background: color-mix(in srgb, var(--ink) calc(var(--level) * 100%), var(--border));
    box-shadow: 0 0 8px color-mix(in srgb, var(--ink) calc(var(--level) * 90%), transparent);
  }
  .map-info {
    border-top: 1px solid var(--line);
    padding: 12px 16px;
    min-height: 94px;
    gap: 16px;
    font-size: 13px;
  }
  .map-info strong { font-weight: 600; }
  .map-info :is(.drive-stats, .device-total, .last-sector) {
    display: inline-block;
    margin-inline-start: 8px;
    color: var(--sky);
    font-size: 12px;
    font-variant-numeric: tabular-nums;
  }
  .map-info p, #demoGallery p, .map-notice {
    margin: 4px 0 0;
    color: var(--muted);
    font: 440 12.5px/1.5 var(--ui);
    text-wrap: pretty;
  }
  .map-notice { padding: 18px; }
  #exploreBlock { flex: none; color: var(--accent); background: var(--accent-bg); border-color: transparent; font-size: 12px; }

  #ioTab[data-runner="ao486"] #systemMap { container-type: inline-size; }
  .board-key { margin-right: auto; padding-left: 6px; color: var(--muted); font: 12px var(--ui); }
  .board-space {
    display: flex;
    padding: 6px clamp(8px, 2cqw, 16px);
    --ink: var(--sky);
  }
  .board-grid {
    position: relative;
    flex: 1;
    display: grid;
    grid-template-columns: repeat(3, minmax(0,1fr));
    grid-template-rows: repeat(6, minmax(60px, 1fr));
    --gap: clamp(4px, 1.3cqw, 10px);
  }
  .board-grid .map-routes { overflow: visible; }
  #ioTab .board-grid [data-block="ao486"] { --ink: var(--accent); }
  #ioTab .board-grid :is([data-block="cache"], [data-block="ddr"]) { --ink: var(--violet); }
  #ioTab .board-grid :is([data-block="pic"], [data-block="pit"], [data-block="rtc"]) { --ink: var(--warn); }
  #ioTab .board-grid :is([data-block="vga"], [data-block="ps2"], [data-block="joystick"]) { --ink: var(--live); }
  #ioTab .board-grid :is([data-block="uart1"], [data-block="uart2"], [data-block="mpu"]) { --ink: var(--rose); }
  .board-grid .device {
    position: relative;
    inset: auto;
    transform: none;
    display: grid;
    grid-template-rows: auto auto;
    grid-template-columns: max-content minmax(0, 1fr);
    gap: 2px 10px;
    justify-content: stretch;
    align-content: center;
    text-align: left;
    margin: 6px var(--gap);
    border-radius: 6px;
    width: auto;
    height: auto;
    max-width: none;
    min-width: 0;
    padding: 4px clamp(7px, 1.7cqw, 14px);
    box-shadow: none;
  }
  .board-grid .device strong { font-size: clamp(11px, 2.1cqw, 14px); grid-column: 1 / -1; }
  .board-grid .device .map-light { top: 10px; right: 10px; }
  .board-grid .device span { font-size: clamp(10px, 1.9cqw, 13px); }
  .board-grid .device:is([data-count="0"], :not([data-count])):not(:hover, [aria-pressed="true"]) {
    color: var(--muted);
    border-color: var(--border);
    background: var(--bg-1);
  }
  .board-grid .device[data-count="0"] span { color: var(--muted); }
  .device-history {
    width: 100%; height: 16px; stroke: var(--ink);
    stroke-width: 3;
    background: linear-gradient(var(--border),var(--border)) bottom / 100% 1px no-repeat;
  }
  @container (max-width: 460px) {
    .board-grid .device { column-gap: 4px; padding: 3px 6px; }
    .board-grid .device .map-light { width: 5px; height: 5px; right: 6px; }
    .board-key { font-size: 10px; padding: 0; }
  }
  @container (max-width: 385px) {
    .board-grid { grid-template-rows: repeat(6, 70px); }
    .board-grid .device { grid-template-columns: minmax(0, 1fr); }
    .device-history { height: 10px; }
    .board-grid .device strong { font-size: 10px; }
    .board-key { display: none; }
  }

  #systemActivity, .io-details { grid-column: 1 / -1; }
  #systemActivity { padding: 13px 16px 16px; contain: layout paint; }
  .metrics-title { gap: 14px; color: var(--muted); font-size: 12px; }
  .metrics-title h2 { color: var(--text); }
  .region-key { display: inline-flex; align-items: center; gap: 6px; }
  .region-key:first-of-type, .metrics-title > .region-key:nth-child(3) { margin-left: auto; }
  .region-key::before { content: ''; width: 8px; height: 8px; border-radius: 2px; background: var(--violet); }
  .region-key.written::before { background: var(--warn); }
  .metrics-row { display: grid; grid-auto-flow: column; grid-auto-columns: minmax(0,1fr); gap: 0; margin-top: 14px; }
  .metrics-row:has(.region-strip) { grid-template-columns: repeat(3,minmax(0,1fr)) minmax(0,1.4fr); }
  .metrics-row > div { min-width: 0; padding: 0 20px; border-left: 1px solid var(--line); }
  .metrics-row > div:first-child { padding-left: 0; border-left: 0; }
  .metrics-row > div:last-child { padding-right: 0; }
  .metric-label { color: var(--muted); font-size: 12px; }
  .metric-label span { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .metric-label b { font: 500 12px/1.5 var(--mono); color: var(--ink); white-space: nowrap; }
  .region-strip .metric-label b { color: var(--text); font-size: 11px; }
  .activity-plot svg, .region-cells { width: 100%; height: 28px; margin-top: 8px; }
  .activity-plot svg {
    display: block;
    stroke: var(--ink);
    stroke-width: 2.7;
    background: repeating-linear-gradient(to right, var(--line) 0 2%,transparent 2% 3%) bottom / 100% 2px no-repeat;
  }
  .region-cells { display: flex; gap: 2px; }
  .region-cells i {
    flex: 1;
    border-radius: 2px;
    background-color: color-mix(in srgb, var(--ink) calc(var(--level) * 100%), var(--line));
  }
  .region-cells .region-write { --ink: var(--warn); }
  .io-details { padding: 12px 16px; font-size: 13px; }
  .io-details summary { cursor: pointer; color: var(--muted); font-weight: 510; }
  .io-layout { display: grid; gap: 12px; margin-top: 14px; }
  @media (prefers-reduced-motion: no-preference) {
    .map-pulse { transition: opacity .12s linear; }
    .map-light { transition: background-color .12s linear; }
  }

  .viewer:has(> #ioTab[data-runner="gameboy"]) { --inset-width: min(198px, 42cqw); }
  #ioTab.is-inset {
    display: flex;
    flex-direction: column;
    position: absolute;
    z-index: 3;
    bottom: 18px;
    right: 18px;
    gap: 6px;
    width: var(--inset-width);
    max-height: 65%;
    padding: 8px;
    border-radius: 12px;
    border: 1px solid var(--border);
    background: var(--bg-1);
    box-shadow: 0 8px 30px #0005;
  }
  #ioTab.is-inset .inset-tools { display: flex; }
  .inset-tools button { font-size: 12px; padding: 2px 6px; min-height: 28px; border-color: transparent; background: transparent; }
  #hideInset { font-size: 19px; width: 28px; }
  #ioTab.is-inset :is(.board-heading,.io-keyboard-panel,#systemMap,#systemActivity,.io-details,#dosHardware) { display: none; }
  #ioTab.is-inset .io-display-panel { min-height: 0; aspect-ratio: 280/192; border: 0; }
  #ioTab.is-inset .screen-output { font: 400 1.95cqw/1.2 var(--mono); padding: 3px; }
  #ioTab.is-inset:is([data-runner="apple2"],[data-runner="mos6502"]) .screen-output { font: 400 3.2cqw/1.22 var(--mono); padding: 3px; }
  /* Keep the selection and its actions beside the floating display. The
     probe measures cqw inside the narrower, padded graph panel. */
  #ioTab.is-inset ~ #componentGraphTab .schematic-probe {
    padding-inline-end: calc(var(--inset-width) + 16px);
  }
  @container (max-width: 330px) {
    #ioTab.is-inset ~ #componentGraphTab .schematic-probe [data-info] { flex-basis: 100%; }
  }

  .app-shell.presenting { grid-template-columns: minmax(0,1fr); width: 100%; background: var(--bg-0); }
  .presenting :is(#controlsPanel,#settingsBackdrop,#sidebarToggleBtn,#terminalPanel,#terminalToggleBtn,.io-details) { display: none; }
  .presenting .viewer { grid-area: 2 / 1; }
  .presenting #ioTab { --panel-height: max(396px, calc(100dvh - 295px)); }
  .presenting #presentView { border-color: var(--accent); }
  #shareStatus {
    position: fixed;
    z-index: 10;
    bottom: 24px;
    left: 50%;
    transform: translateX(-50%);
    background: var(--text);
    color: var(--bg-1);
    font-size: 13px;
    padding: 10px 16px;
    border-radius: 8px;
  }
  #demoGallery {
    color: var(--text);
    background: var(--bg-1);
    width: min(700px, 94vw);
    max-height: 86dvh;
    padding: 22px;
    border: 1px solid var(--border);
    border-radius: 16px;
  }
  #demoGallery::backdrop { background: #020717a8; }
  #demoGallery h2 { font-size: 19px; }
  #demoGallery form > button { margin-top: 12px; }
  #demoGallery .gallery-header button { display: grid; place-items: center; margin: 0; }
  #demoGallery input { margin: 12px 0; }
  .gallery-filter { display: flex; gap: 5px; margin-top: 14px; flex-wrap: wrap; }
  #demoGallery .gallery-filter button {
    display: flex; align-items: center; gap: 5px; padding: 6px clamp(6px, 1.4vw, 12px);
    font-size: 12px; height: auto; box-shadow: none;
  }
  .gallery-filter small { opacity: .8; font: 500 11px var(--mono); }
  #demoGallery .gallery-filter [aria-pressed=true] { background: var(--accent); color: var(--bg-0); }
  .gallery-grid time { margin: 0 8px 0 auto; color: var(--muted); font: 500 11px var(--mono); }
  .gallery-grid img { float: right; margin: 12px 0 4px 12px; border-radius: 4px; image-rendering: pixelated; }
  .gallery-grid img.square { width: 63px; }
  .gallery-grid { display: grid; grid-template-columns: repeat(auto-fit,minmax(min(250px,100%),1fr)); gap: 12px; margin-top: 12px; }
  .gallery-grid a { padding: 15px; border: 1px solid var(--line); border-radius: 9px; text-decoration: none; background: var(--bg-0); }
  .gallery-grid a:is(:hover, :focus-visible) { border-color: var(--accent); }
  @media (max-width: 460px) {
    #demoGallery { padding: 14px; }
    .gallery-grid { gap: 8px; }
    .gallery-grid a { padding: 12px; }
    #demoGallery .gallery-filter button { font-size: 11px; padding: 7px 6px; }
  }
  .gallery-grid span { display: flex; align-items: center; justify-content: space-between; font-size: 12px; }
  .gallery-grid strong { display: block; margin-top: 12px; font-size: 15px; color: var(--text); }

  @container (max-width: 960px) {
    .view-actions button { padding-inline: 6px; }
    .view-actions #shareView span { display: none; }
    .tabs { gap: 3px; }
    .tabs .tab-btn { font-size: 12px; }
    .metrics-row > div { padding-inline: 10px; }
  }
  @container (max-width: 840px) {
    #ioTab { grid-template-columns: minmax(0,1fr); --panel-height: clamp(350px, 76cqw, 540px); }
    #systemMap { min-height: clamp(375px, 68cqw, 490px); }
    .metrics-row, .metrics-row:has(.region-strip) { grid-template-columns: repeat(2,minmax(0,1fr)); grid-auto-flow: row; row-gap: 16px; }
    .metrics-row > div:nth-child(odd) { padding-left: 0; border: 0; }
    .metrics-row > div:nth-child(even) { padding-right: 0; }
    .viewer-header { flex-wrap: wrap; gap: 0; }
    .viewer-header .tabs { flex: 1; gap: 2px; }
    .tabs .ui-icon { display: none; }
  }
  @container (max-width: 670px) {
    .viewer-header .tabs { flex: 1 1 100%; display: grid; grid-template-columns: repeat(3,minmax(0,1fr)); padding: 0; gap: 0; }
    .tabs .tab-btn { height: 38px; }
    .tabs .ui-icon { display: block; }
    .view-actions { padding: 3px 10px; width: 100%; justify-content: flex-end; border-top: 1px solid var(--line); }
    .view-actions #shareView span { display: inline; }
    #showDemos { margin-right: auto; }
    .metrics-title { flex-wrap: wrap; gap: 8px; }
    .metrics-title .region-key:nth-child(3) { margin-left: 0; }
    .region-strip .metric-label { flex-wrap: wrap; }
  }
  @container (max-width: 540px) {
    .metrics-row, .metrics-row:has(.region-strip) { grid-template-columns: repeat(3,minmax(0,1fr)); }
    .metrics-row .activity-plot .metric-label { flex-direction: column; align-items: flex-start; gap: 2px; }
    .activity-plot .metric-label span { max-width: 100%; }
    .activity-plot .metric-label b { font-size: 11px; }
    .metrics-row .activity-plot:nth-child(3) { padding: 0 0 0 9px; border-left: 1px solid var(--line); }
    .metrics-row .region-strip:last-child { grid-column: 1 / -1; padding: 0; border: 0; }
    .region-strip .metric-label b { font-size: 10px; }
  }
  @container (max-width: 480px) {
    .keyboard-hint { display: none; }
    .map-info { padding: 12px; gap: 8px; }
    .map-info p { font-size: 12px; }
    .map-node { width: 28%; }
    .map-node.center-node { width: 26%; }
    .map-node strong { font-size: 11px; }
    .board-heading { padding: 10px 12px; }
    .io-toggle-row { gap: 7px; }
    .io-toggle-row .toggle-pill { font-size: 11px; }
    .io-keyboard-panel { padding-inline: 9px; }
    .io-keyboard-panel .ui-icon { display: none; }
    #apple2KeyStatus { margin: 0 auto 0 0; white-space: normal; }
    .metrics-row .metric-label { flex-wrap: wrap; gap: 3px; }
  }
  @container (max-width: 360px) {
    .tabs .ui-icon { display: none; }
    .map-light { width: 4px; height: 4px; right: 6px; top: 6px; }
    .map-node span { font-size: 9px; }
    .map-node strong { font-size: 10px; }
    .map-info { flex-wrap: wrap; }
    #ioTab .io-toggle-row { gap: 5px; }
    #ioTab .toggle-pill { font-size: 10px; gap: 3px; }
  }
  @media (min-width: 901px) and (max-width: 1120px) {
    .workspace-brand h1 span { display: none; }
    .workspace-header button { padding-inline: 7px; }
    .workspace-header { gap: 8px; }
    .workspace-header #sidebarToggleBtn { margin-right: 0; }
    .workspace-header .transport .ui-icon { display: none; }
    .runner-picker { max-width: 255px; }
  }
  @media (max-width: 900px) {
    .workspace-header {
      display: grid;
      grid-template-columns: minmax(0,1fr) auto auto auto;
      grid-template-areas: 'brand status rate terminal' 'runner buttons buttons speed';
      gap: 7px 10px;
    }
    .workspace-brand { grid-area: brand; }
    .execution { grid-area: status; }
    #achievedSpeed { grid-area: rate; }
    #terminalToggleBtn { grid-area: terminal; justify-self: end; }
    .runner-picker { grid-area: runner; }
    .workspace-header .transport { grid-area: buttons; }
    #runSpeed { grid-area: speed; }
  }
  @media (max-width: 720px) {
    .workspace-header {
      grid-template-columns: minmax(0,1fr) auto auto auto;
      grid-template-areas: 'brand status rate terminal' 'runner runner runner speed' 'buttons buttons buttons buttons';
    }
    .workspace-header .transport button { flex: 1; }
    #runSpeed { justify-self: end; grid-column: 3 / -1; }
    .workspace-header .runner-picker { margin-right: 50px; }
  }
  @media (max-width: 540px) {
    .workspace-brand h1 span { display: none; }
    .workspace-header { gap: 6px; }
    .workspace-header .workspace-brand { gap: 4px; }
    #achievedSpeed { font-size: 10px; min-width: 6ch; }
  }
  @media (max-width: 390px) {
    .workspace-brand h1 a svg { display: none; }
    .execution .cycle-label { font-size: 10px; }
  }
`;
