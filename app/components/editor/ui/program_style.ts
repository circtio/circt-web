export const PROGRAM_STYLE = `
  #editorTab[data-mode="program"] {
    display: none;
    grid-template-columns: auto 1fr;
    grid-template-rows: auto minmax(540px, 1fr);
    align-content: start;
    gap: 10px;
  }
  #editorTab[data-mode="program"].active { display: grid; }
  #editorTab[data-mode="program"] .editor-modes { align-self: center; }
  #editorTab[data-mode="program"] .editor-modes button { padding-inline: 9px; font-size: 12px; }
  #editorProgram { display: contents; }
  #editorProgram [hidden], #programDisplay [hidden], #sourceStop[hidden] { display: none; }
  #programUnavailable { grid-column: 1 / -1; padding: 20px; color: var(--muted); }
  #editorProgram, #sourceStop { font-size: 12.5px; }
  #editorProgram .ui-icon { color: var(--accent); flex-shrink: 0; width: 16px; height: 16px; }
  .program-actions, .program-actions button, .program-id, .program-pane :is(header, footer, label), .binary-name {
    display: flex; align-items: center; gap: 8px; min-width: 0;
  }
  .program-actions { justify-content: flex-end; flex-wrap: wrap; gap: 6px; }
  .program-actions button { font-size: 12px; padding-inline: 10px; gap: 6px; }
  #programLoad { background: var(--primary); border-color: var(--primary); color: white; }
  #programLoad .ui-icon { color: white; }
  #programLoad:hover:enabled { background: var(--primary-hover); }
  #editorProgram[data-loaded="true"] #programLoad { background: var(--bg-2); border-color: var(--border); color: var(--text); }
  #editorProgram[data-loaded="true"] #programLoad .ui-icon { color: var(--accent); }
  #editorProgram[data-loaded="true"] #programLoad:hover { border-color: var(--accent); }
  .program-id { margin-right: auto; padding: 0 8px; color: var(--muted); flex-wrap: wrap; }
  .program-id strong { color: var(--text); font-weight: 600; }
  .program-grid {
    grid-column: 1 / -1; display: grid; grid-template-columns: minmax(0, 1.45fr) minmax(337px, 1fr);
    gap: 12px; min-height: 0;
  }
  .program-work, .program-output {
    min-height: 0; min-width: 0; display: grid; grid-template-columns: minmax(0,1fr); gap: 10px;
  }
  .program-work { grid-template-rows: minmax(310px, 1fr) clamp(116px, 18vh, 220px); }
  .program-output { grid-template-rows: clamp(155px, 25vh, 252px) minmax(250px, 1fr); }
  .program-pane {
    display: flex; flex-direction: column; min-width: 0; min-height: 0; overflow: hidden;
    border-radius: 10px; border: 1px solid var(--line); background: var(--bg-0); color: var(--text);
    --highlight: color-mix(in srgb, var(--warn) 14%, var(--bg-0));
    --ink: var(--warn);
  }
  .program-pane header, .program-pane footer, .binary-name {
    margin: 0; padding: 4px 14px; min-height: 38px; background: var(--bg-1);
    color: var(--muted); border-bottom: 1px solid var(--line); font-size: 12px;
    justify-content: space-between; flex-wrap: wrap;
  }
  .program-pane header h2 { margin: 0 auto 0 0; padding: 0; font: 580 13px/1.5 var(--ui); color: var(--text); }
  .program-pane header label { font-size: 12px; white-space: nowrap; cursor: pointer; gap: 6px; }
  .program-pane label input { margin: 0; width: 14px; height: 14px; }
  .program-pane button, .program-pane button:disabled {
    margin: 0; background: transparent; min-height: 25px; border: 0; border-radius: 3px;
    color: var(--accent); padding: 0 2px; font-size: 12px;
  }
  .program-pane button:hover:enabled { background: var(--hover); color: var(--text); }
  .program-pane footer { border: 0; border-top: 1px solid var(--line); min-height: 34px; }
  .program-pane footer .error, #editorProgram[data-stopped=true] #programStatus, #sourceStop { color: var(--danger); }
  #sourceStop { white-space: nowrap; border-color: var(--line); padding-inline: 8px; min-height: 28px; }
  #programNext { display: inline-flex; align-items: center; gap: 6px; }
  #programNext::before { content: '›|'; font-weight: 700; }
  #programPC { font: 500 12px/1.4 var(--mono); color: var(--ink); }
  #programFile, #programBin { color: var(--text); font: 540 12px/1.4 var(--mono); }
  #programSize { margin-right: auto; }
  #programDownloadMap { font: 450 12px/1.4 var(--mono); }
  #programBuildState { color: var(--live); }
  .program-buffer {
    flex: 1; display: grid; grid-template-columns: minmax(58px,auto) minmax(0,1fr); min-height: 0;
    position: relative;
  }
  .program-text { min-width: 0; min-height: 0; position: relative; }
  #programSource, #programInk, #programGutter {
    font: 450 14px/22px var(--mono); font-variant-ligatures: none; letter-spacing: 0;
    margin: 0; padding: 10px 0 20px; border: 0; background: transparent; white-space: pre;
    tab-size: 4; word-break: normal; overflow-wrap: normal; border-radius: 0; scrollbar-width: thin;
  }
  #programSource, #programInk { position: absolute; inset: 0; height: 100%; width: 100%; }
  #programSource {
    color: transparent; caret-color: var(--text); padding: 10px 14px 20px;
    overflow: auto; resize: none; outline-offset: -2px; outline-width: 1px; min-height: 0;
  }
  #programSource::selection { background: color-mix(in srgb, var(--accent) 36%, transparent); }
  #programInk { color: var(--text); overflow: hidden; pointer-events: none; padding-bottom: 40px; }
  #programInk div { min-width: 100%; width: max-content; height: 22px; padding-inline: 14px 36px; }
  #programInk i { font-style: normal; }
  .tok-label { color: var(--accent); }
  .tok-op { color: #bca8ff; }
  .tok-string { color: var(--live); }
  .tok-number { color: var(--warn); }
  .tok-register { color: #79d8ff; }
  .tok-comment { color: #8fa2be; }
  body:not(.theme-shenzhen) :is(.tok-op,.tok-register,.tok-comment) { color: #6530ba; }
  body:not(.theme-shenzhen) .tok-register { color: #006580; }
  body:not(.theme-shenzhen) .tok-comment { color: #58677d; }
  #programGutter {
    height: 0; min-height: 100%; border-right: 1px solid var(--line); overflow: hidden;
    color: var(--muted); background: color-mix(in srgb,var(--bg-1) 46%,var(--bg-0)); padding-bottom: 40px;
  }
  #programGutter button {
    display: block; width: 100%; min-height: 0; height: 22px; padding: 0 10px 0 26px;
    position: relative; color: var(--muted); font: 440 12px/22px var(--mono); border-radius: 0;
    text-align: right; opacity: 1; user-select: none;
  }
  #programGutter button:disabled { cursor: default; color: color-mix(in srgb, var(--muted) 60%, var(--bg-0)); }
  #programGutter button:enabled::before {
    content: ''; position: absolute; width: 8px; height: 8px; border-radius: 50%;
    inset: 7px auto auto 10px; background: var(--muted); opacity: .16;
  }
  #programGutter button:is(:hover,[aria-pressed="true"])::before { opacity: 1; background: var(--danger); }
  #programGutter button[aria-pressed="true"] { color: var(--danger); }
  #programGutter button[aria-current="step"]::after {
    position: absolute; content: ''; top: 6px; left: 21px;
    border: 5px solid transparent; border-left: 6px solid var(--ink);
  }
  #programGutter [aria-current="step"], #programMap [aria-current="step"], #programInk [aria-current="step"],
  .byte-row [aria-current="step"] { background: var(--highlight); color: var(--ink); }
  #programGutter [aria-current="step"], #programMap [aria-current="step"] { box-shadow: inset 3px 0 var(--ink); }
  #programDisplay { background: #050c14; display: flex; min-height: 0; flex: 1; justify-content: center; }
  #programDisplay :is(#programLCD, .hires-canvas) { height: 100%; width: 100%; object-fit: contain; image-rendering: pixelated; }
  #programDisplay .screen-output { font-family: var(--mono); font-size: 12px; }
  #programLCD { max-width: 100%; }
  #programSystem { display: inline-flex; align-items: center; gap: 4px; }
  #programDisplay .sp-board :is(header,footer) { min-height: auto; background: transparent; color: inherit; }
  /* Use the VGA text mirror at editor height. System retains the original 720 × 400 raster. */
  #editorProgram:is([data-runner="ao486"],[data-runner="ao486_cpu"])[data-loaded=true] #programDisplay .hires-canvas {
    display: none;
  }
  #editorProgram:is([data-runner="ao486"],[data-runner="ao486_cpu"])[data-loaded=true] #programDisplay .screen-output {
    display: block;
    font-size: clamp(12px, 1.93cqw, 16px);
    color: #8eeaf4;
  }
  .program-scroll {
    flex: 1; padding: 6px 0; overflow: auto; font: 450 12.5px/1.5 var(--mono); scrollbar-width: thin;
    font-variant-ligatures: none;
  }
  .program-scroll p { padding: 0 14px; margin: 10px 0; color: var(--muted); font: 13px/1.5 var(--ui); }
  .byte-row { display: grid; grid-template-columns: 9ch repeat(8, minmax(2.5ch,1fr)); padding-inline: 14px; line-height: 22px; }
  .byte-row span:first-child { color: var(--accent); }
  .byte-row span + span { text-align: center; }
  .byte-row [data-modified] { color: var(--live); }
  .map-columns, #programMap button {
    display: grid; grid-template-columns: 6ch 11ch minmax(0,1fr); gap: 1ch; white-space: nowrap;
    width: 100%; padding: 0 14px; text-align: left; align-items: center; height: 27px; border-radius: 0;
    color: var(--text); font: 430 12.5px/1 var(--mono);
  }
  .map-columns span { overflow: hidden; text-overflow: ellipsis; }
  div.map-columns { background: var(--bg-1); border-bottom: 1px solid var(--line); color: var(--muted); font-size: 11.5px; }
  #programMap button span:first-child { color: var(--muted); }
  #programMap button span:nth-child(2) { color: var(--accent); }
  #programMap button[data-kind="data"] span:last-child { color: var(--live); }
  #programMap button[aria-current="step"] span { color: var(--ink); }
  .program-guide { grid-column: 1 / -1; font-size: 12px; color: var(--muted); }
  /* Chromium otherwise checks the collapsed help for every selected line. */
  .program-guide:not([open])::details-content { display: none; }
  .program-guide summary { cursor: pointer; }
  .program-guide p { max-width: 85ch; line-height: 1.6; }
  @container (max-width: 1080px) {
    #editorTab[data-mode="program"] { grid-template-columns: minmax(0,1fr); grid-template-rows: auto auto minmax(515px,1fr); }
    .program-id { padding-left: 0; }
  }
  @container (max-width: 770px) {
    #editorTab[data-mode="program"] { grid-template-rows: max-content max-content max-content; }
    .program-grid {
      grid-template-columns: minmax(0, 1fr);
      grid-auto-rows: max-content;
      min-height: max-content;
    }
    .program-grid > div { min-height: max-content; }
    .program-work { grid-template-rows: clamp(400px, 66vh, 680px) 160px; }
    .program-output { grid-template-rows: 220px 410px; }
    .program-id { width: 100%; padding-block: 4px; }
    .program-actions { justify-content: start; }
    .program-pane header { padding-inline: 9px; }
    #programSource, #programInk { font-size: 13px; }
    #editorTab[data-mode="program"] .editor-modes button { font-size: 11px; padding-inline: 5px; }
    .program-grid :is(.binary-name,footer) { padding-inline: 8px; }
    .byte-row, #programMap button, div.map-columns { font-size: 11px; padding-inline: 9px; }
    #sourceStop { font-size: 11px; min-width: 50px; padding-inline: 3px; }
  }
`;
