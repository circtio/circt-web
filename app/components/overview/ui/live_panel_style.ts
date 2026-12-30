export const livePanelStyle = `
  #systemMemory, #systemWaveforms { min-height: 158px; }
  .live-preview {
    /* Let the System grid choose height, independent of each trace's SVG aspect ratio. */
    container: preview / size;
    display: grid;
    grid-template-rows: 34px minmax(0, 1fr);
    height: 100%;
    min-height: 156px;
    color: var(--text);
    overflow: hidden;
    font: 450 12px/1.35 var(--ui);
  }
  .live-preview header, .live-preview h2, .live-preview button, .preview-switch {
    display: flex;
    align-items: center;
  }
  .live-preview header {
    gap: 3px;
    padding: 2px 7px 2px 12px;
    border-bottom: 1px solid var(--line);
    color: var(--muted);
    font-size: 11.5px;
  }
  .board-panel .live-preview h2 {
    color: var(--text);
    font-size: 12.5px;
    gap: 7px;
    margin-right: auto;
    letter-spacing: 0;
  }
  .live-preview .ui-icon { width: 15px; height: 15px; stroke-width: 1.7; }
  .live-preview h2 .ui-icon { color: var(--accent); }
  .live-preview button {
    background: transparent;
    border-color: transparent;
    color: inherit;
    justify-content: center;
    min-width: 27px;
    min-height: 27px;
    padding: 3px;
    font-size: inherit;
  }
  .live-preview button:disabled { opacity: .4; }
  .live-preview button:hover:not(:disabled) { background: var(--hover); color: var(--text); }
  .live-preview button:focus-visible { outline-offset: -1px; }
  .preview-switch { gap: 2px; }
  .preview-switch button { padding-inline: 6px; }
  .preview-switch button[aria-pressed=true] { color: var(--accent); background: var(--accent-bg); }
  .preview-caption, .preview-name {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .preview-range { font-family: var(--mono); margin-right: 5px; }
  .preview-empty { margin: auto; color: var(--muted); padding: 8px; text-align: center; }
  .preview-memory, .preview-traces {
    min-height: 0;
    overflow: hidden;
    background: var(--bg-0);
    font: 450 11.5px/1.25 var(--mono);
    font-variant-numeric: tabular-nums;
  }
  .preview-memory { padding: 0 10px 4px; }
  .preview-memory table {
    width: 100%;
    height: 100%;
    font: inherit;
    border-collapse: collapse;
    table-layout: fixed;
    text-align: left;
  }
  .preview-memory th, .preview-memory td { padding: 0; font-weight: inherit; }
  .preview-memory th:first-child { width: 10ch; }
  .preview-memory :is(th,td):last-child { width: calc((var(--columns) + .5) * 1ch); white-space: pre; }
  .preview-memory thead { height: 21px; border-bottom: 1px solid var(--line); }
  .preview-memory thead th, .preview-memory td:last-child { color: var(--muted); }
  .preview-memory tbody th { color: var(--accent); }
  .preview-memory td[data-printable] { color: var(--live); }
  .preview-memory td[data-dim] { color: var(--muted); }
  .preview-memory td[data-pc] span {
    color: var(--text);
    background: var(--accent-bg);
    outline: 1px solid var(--accent);
    padding: 1px 2px;
    margin-inline: -2px;
    border-radius: 3px;
  }
  .preview-traces { display: grid; grid-auto-rows: minmax(0, 1fr); }
  .preview-lane {
    display: grid;
    grid-template-columns: var(--label) minmax(0,1fr);
    align-items: center;
    color: var(--accent);
    border-bottom: 1px solid var(--line);
    background: linear-gradient(to right, var(--bg-1) var(--label), transparent var(--label));
    --label: clamp(184px, 28%, 315px);
  }
  .preview-lane:last-child { border-bottom: 0; }
  .preview-lane:nth-child(6n+2) { color: var(--live); }
  .preview-lane:nth-child(6n+3) { color: var(--sky); }
  .preview-lane:nth-child(6n+4) { color: var(--violet); }
  .preview-lane:nth-child(6n+5) { color: var(--warn); }
  .preview-lane:nth-child(6n+6) { color: var(--rose); }
  .preview-label {
    min-width: 0;
    display: flex;
    padding-inline: 10px 8px;
    justify-content: space-between;
    gap: 6px;
  }
  .preview-name { color: var(--text); }
  .preview-lane svg {
    display: block;
    height: 100%;
    width: 100%;
    min-width: 0;
    min-height: 0;
    border-left: 1px solid var(--line);
    background-image: linear-gradient(to right, transparent calc(100% - 1px), color-mix(in srgb, var(--line) 52%, transparent) 0);
    background-size: calc(100% / var(--samples)) 100%;
  }
  @container preview (max-width: 460px) {
    .live-preview header { gap: 1px; padding-inline: 8px 4px; }
    .preview-memory { padding-inline: 7px; }
    .preview-range { font-size: 10.5px; }
    .preview-memory, .preview-traces { font-size: 11px; }
    .preview-lane { --label: 144px; }
    .preview-label { padding-inline: 7px; }
  }
  @container preview (max-width: 350px) {
    .live-preview h2 .ui-icon, .preview-early { display: none; }
    .live-preview header { font-size: 11px; }
    .preview-switch button { padding-inline: 3px; }
    .live-preview button { min-width: 24px; }
    .preview-lane { --label: 49%; }
  }
  @container preview (max-width: 270px) {
    .live-preview h2 { font-size: 11px; }
    .preview-caption { display: none; }
    .preview-switch button { font-size: 10px; }
  }
`;
