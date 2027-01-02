export const SHELL_RESPONSIVE_STYLE = String.raw`
  @media (max-width: 1180px) {
    .tabs { gap: 4px; }
  }
  @media (max-width: 1020px) {
    .tabs { justify-content: space-between; }
    .tab-btn { gap: 5px; font-size: 12px; }
    .tab-btn .ui-icon { width: 14px; }
  }
  @media (max-width: 900px) {
    .viewer .tab-btn { min-height: 40px; }
    .panel-collapse-btn { width: 36px; min-height: 34px; }
  }
  @media (max-width: 760px), (min-width: 901px) and (max-width: 1030px) {
    .dashboard-layout-root {
      --dashboard-columns: 1;
      grid-template-columns: minmax(0, 1fr);
    }
    .component-layout { grid-template-columns: minmax(0,1fr); }
    .io-debug-panel rhdl-apple2-debug { max-height: 325px; }
    .component-graph-layout { min-height: 0; min-width: 0; }
    .component-left, .component-right { grid-template-rows: auto; }
  }
  @media (max-width: 600px) {
    .tabs { display: grid; grid-template-columns: repeat(3,minmax(0,1fr)); gap: 0; padding: 0; }
    .tab-btn { padding: 0 3px; height: 40px; font-size: 12px; }
    .tab-btn.active { background: var(--accent-bg); }
    .subpanel { padding: 8px 10px 10px; }
    .row { gap: 6px; }
    .status { font-size: 11px; }
    .screen-output { min-height: 245px; font-size: clamp(10px, 2.9vw, 13px); }
    .terminal-panel { height: 42dvh; }
    .terminal-panel-header .status { font-size: 10px; }
    .memory-dumps-controls .row { align-items: center; }
    .memory-dumps-controls .row button { flex: 1 1 auto; }
    .memory-dumps-controls .row input[type=file] { flex-basis: 100%; }
  }
  @media (hover: none) {
    .dashboard-row-resize-handle { display: none; }
  }
  @media (max-width: 359px) {
    .tabs .ui-icon { display: none; }
    .toggle-pill { margin-right: 0; gap: 4px; }
  }
`;
