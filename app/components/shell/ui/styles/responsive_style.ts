export const SHELL_RESPONSIVE_STYLE = String.raw`
  @media (max-width: 1180px) {
    .workspace-brand { min-width: auto; }
    #terminalToggleBtn span { display: none; }
    #terminalToggleBtn { width: 36px; padding: 0; }
    .tabs { gap: 4px; }
  }
  @media (max-width: 1020px) {
    .workspace-brand h1 span { display: none; }
    .tabs { justify-content: space-between; }
    .tab-btn { gap: 5px; font-size: 12px; }
    .tab-btn .ui-icon { width: 14px; }
    .workspace-header .transport button { padding-inline: 8px; }
    .cycle-label { font-size: 11px; }
  }
  @media (max-width: 900px) {
    .app-shell { grid-template-columns: minmax(0, 1fr); }
    .workspace-header { flex-wrap: wrap; gap: 8px; padding-block: 9px; }
    .workspace-brand { flex: 1 1 auto; }
    .workspace-brand h1 span { display: inline; }
    .runner-picker { order: 1; max-width: none; flex-basis: 35%; }
    .transport { order: 2; }
    .execution { margin: 0; }
    .execution, .transport { min-width: 0; }
    .viewer { grid-area: 2 / 1; }
    .controls, #settingsBackdrop { grid-area: 2 / 1; z-index: 4; }
    .controls { width: min(350px, calc(100vw - 32px)); box-shadow: 12px 12px 32px #02081330; }
    #settingsBackdrop { display: block; z-index: 3; background: #060c1866; }
    .controls-collapsed #settingsBackdrop { display: none; }
    .settings-heading { position: sticky; top: 0; z-index: 2; background: var(--bg-1); }
    #closeSettingsBtn { display: grid; place-items: center; padding: 0; min-width: 36px; }
    .workspace-header button, .runner-picker select { min-height: 38px; }
    .controls button, .controls input, .controls select { min-height: 36px; }
    .viewer .tab-btn { min-height: 40px; }
    .panel-collapse-btn { width: 36px; min-height: 34px; }
  }
  @media (min-width: 601px) and (max-width: 900px) {
    .workspace-header { display: grid; grid-template-columns: 1fr auto auto; }
    .workspace-header .transport { justify-content: flex-end; grid-column: 2 / -1; }
  }
  @media (max-width: 760px), (min-width: 901px) and (max-width: 1030px) {
    .dashboard-layout-root, #ioTab.dashboard-layout-root {
      --dashboard-columns: 1;
      grid-template-columns: minmax(0, 1fr);
    }
    #editorTab { grid-template-rows: max-content max-content; }
    .editor-top-layout { grid-template-rows: 425px 375px; }
    .editor-top-layout, .component-layout { grid-template-columns: minmax(0,1fr); }
    .editor-code-panel { min-height: 420px; }
    .editor-terminal-panel { min-height: 375px; }
    .editor-trace-panel { min-height: 340px; }
    .io-debug-panel rhdl-apple2-debug { max-height: 325px; }
    .component-graph-layout { min-height: 0; min-width: 0; }
    .component-left, .component-right { grid-template-rows: auto; }
  }
  @media (max-width: 600px) {
    .app-shell { --space: 10px; }
    .workspace-header .runner-picker, .workspace-header .transport { flex: 1 1 100%; }
    .workspace-brand h1 { font-size: 16px; }
    .workspace-header #sidebarToggleBtn { margin: 0; }
    .workspace-header .transport button { flex: 1; font-size: 12px; padding-inline: 5px; gap: 3px; }
    .transport .ui-icon { width: 14px; }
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
  @media (max-width: 405px) {
    .workspace-brand h1 span { display: none; }
  }
  @media (hover: none) {
    .dashboard-row-resize-handle { display: none; }
  }
  @media (max-width: 359px) {
    .tabs .ui-icon { display: none; }
    .workspace-header .transport button { font-size: 11.5px; }
    .toggle-pill { margin-right: 0; gap: 4px; }
  }
`;
