export const SHELL_BASE_STYLE = String.raw`
  * { box-sizing: border-box; }
  body {
    margin: 0;
    font: 440 14px/1.45 var(--ui);
    font-synthesis: none;
    color: var(--text);
    background: var(--bg-0);
  }
  h1, h2, h3 {
    margin: 0;
    font-weight: 600;
    line-height: 1.3;
    letter-spacing: -.025em;
  }
  h2 { font-size: 14px; }
  h3 { font-size: 13px; }
  a { color: var(--accent); text-underline-offset: 3px; }
  code { font-family: var(--mono); }
  button, input, select, textarea {
    min-width: 0;
    max-width: 100%;
    min-height: 32px;
    margin: 0;
    border: 1px solid var(--border);
    border-radius: 6px;
    color: var(--text);
    font: 450 13px/1.35 var(--ui);
    background: var(--bg-0);
    padding: 6px 9px;
  }
  input, select, textarea { width: 100%; }
  input, textarea { font-family: var(--mono); }
  input:is([type="checkbox"], [type="radio"]) {
    width: 15px;
    height: 15px;
    min-height: 0;
    accent-color: var(--primary);
    cursor: pointer;
  }
  input::placeholder, textarea::placeholder { color: var(--muted); }
  textarea { resize: vertical; min-height: 150px; }
  button {
    cursor: pointer;
    font-weight: 540;
    background: var(--bg-2);
    white-space: nowrap;
  }
  button:hover:not(:disabled) { background: var(--hover); }
  button:disabled, select:disabled { cursor: default; opacity: .58; }
  button:focus-visible, input:focus-visible, select:focus-visible,
  textarea:focus-visible, a:focus-visible, [tabindex]:focus-visible {
    outline: 2px solid var(--focus);
    outline-offset: 2px;
  }
  label { color: var(--muted); font-size: 13px; }
  h2 label { font: inherit; color: inherit; }
  button.full { width: 100%; margin-top: 8px; }
  .row {
    display: flex;
    align-items: center;
    gap: 8px;
    margin-bottom: 8px;
    min-width: 0;
  }
  .row button { flex: none; }
  .row.wrap { flex-wrap: wrap; }
  .row.wrap input:not([type="checkbox"]) { flex: 1 1 95px; }
  .status {
    margin: 5px 0 0;
    font: 430 11.5px/1.55 var(--mono);
    color: var(--muted);
    overflow-wrap: anywhere;
  }
  .status:empty { display: none; }
  .status.input-error { color: var(--danger); margin-bottom: 8px; }
  .ui-icon {
    width: 16px;
    height: 16px;
    flex: none;
    fill: none;
    stroke: currentColor;
    stroke-width: 1.8;
    stroke-linecap: round;
    stroke-linejoin: round;
  }
  .app-shell {
    --sidebar-width: clamp(274px, 22.5vw, 310px);
    --space: clamp(12px, 1.25vw, 20px);
    display: grid;
    grid-template-columns: var(--sidebar-width) minmax(0, 1fr);
    grid-template-rows: auto minmax(0, 1fr);
    height: 100vh;
    height: 100dvh;
    overflow: hidden;
  }
  .app-shell.controls-collapsed { grid-template-columns: minmax(0, 1fr); }
  .app-shell.controls-collapsed .controls, #terminalPanel[hidden],
  #settingsBackdrop, #closeSettingsBtn { display: none; }

  /* The board, controls and terminal scroll independently of transport. */
  .workspace-header {
    grid-column: 1 / -1;
    display: flex;
    align-items: center;
    min-width: 0;
    gap: var(--space);
    padding: 12px var(--space);
    border-bottom: 1px solid var(--line);
    background: var(--bg-1);
  }
  .workspace-header button, .workspace-brand, .workspace-brand h1,
  .workspace-brand a, .runner-picker, .transport, .execution {
    display: flex;
    align-items: center;
    gap: 7px;
  }
  .workspace-header button, .runner-picker select { min-height: 35px; }
  .workspace-header button { justify-content: center; padding-inline: 11px; }
  .workspace-header .toolbar-icon-btn {
    color: var(--muted);
    background: transparent;
    border-color: transparent;
  }
  .toolbar-icon-btn .ui-icon { width: 19px; height: 19px; }
  .workspace-header #sidebarToggleBtn { width: 34px; padding: 0; margin-right: 6px; }
  .workspace-header .toolbar-icon-btn.is-active {
    color: var(--accent);
    background: var(--accent-bg);
  }
  .workspace-brand { min-width: calc(var(--sidebar-width) - var(--space)); }
  .workspace-brand h1 { font-size: 18px; font-weight: 710; letter-spacing: -.05em; }
  .workspace-brand a { text-decoration: none; color: inherit; gap: 5px; }
  .workspace-brand svg:not(.ui-icon) { color: var(--accent); }
  .workspace-brand h1 span { font-size: 15px; font-weight: 480; letter-spacing: -.02em; color: var(--muted); }
  .runner-picker { min-width: 0; flex: 1 1 270px; max-width: 318px; }
  .runner-picker select { flex: 1; text-overflow: ellipsis; }
  .runner-picker button, .transport, .execution, #terminalToggleBtn { flex: none; }
  .transport { gap: 5px; }
  .transport button { gap: 5px; }
  .transport #runBtn, #loadRunnerBtn[data-pending="true"], button.full {
    background: var(--primary);
    color: #fff;
    border-color: #3a65ea;
  }
  .transport #runBtn:hover, #loadRunnerBtn[data-pending="true"]:hover, button.full:hover { background: var(--primary-hover); }
  .workspace-header:has([data-state="Running"]) #runBtn {
    color: var(--text);
    border-color: var(--border);
    background: var(--bg-2);
  }
  .workspace-header:has([data-state="Running"]) #pauseBtn {
    color: #fff;
    border-color: #3a65ea;
    background: var(--primary);
  }
  .execution {
    flex-direction: column;
    align-items: flex-start;
    margin-right: auto;
    gap: 0;
    font-size: 12px;
    line-height: 1.45;
  }
  #executionState { display: flex; align-items: center; gap: 6px; font-weight: 560; }
  #executionState::before {
    content: '';
    width: 7px;
    height: 7px;
    border-radius: 50%;
    background: var(--warn);
  }
  #executionState[data-state="Running"]::before { background: var(--live); }
  #executionState[data-state="Error"]::before { background: var(--danger); }
  .cycle-label { color: var(--muted); font: 440 11.5px/1.5 var(--mono); }
  .controls {
    min-height: 0;
    overflow: auto;
    overscroll-behavior: contain;
    border-right: 1px solid var(--line);
    background: var(--bg-1);
    scrollbar-width: thin;
  }
  .settings-heading, .settings-links {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 0 var(--space);
  }
  .settings-heading { min-height: 49px; border-bottom: 1px solid var(--line); }
  .settings-heading h2 { font-size: 15px; }
  .settings-links { padding-block: 16px; font-size: 12px; }
  .settings-links a { color: var(--muted); text-decoration: none; font-variant-emoji: text; }
  .settings-links a:hover { color: var(--accent); text-decoration: underline; }
  .controls section { border-bottom: 1px solid var(--line); padding: 12px var(--space); }
  #sampleSelect { width: auto; flex-basis: 115px; }
  #irFileInput { flex-basis: 100%; }
  .controls .row > label { flex: 1 0 auto; }
  .controls .row input[type="number"] { max-width: 93px; text-align: right; }
  .controls .row select { flex: 1 1 auto; }
  .trace-settings .row { gap: 5px; }
  .trace-settings .row button { flex: 1 1 auto; font-size: 12px; padding-inline: 6px; }
  .text-action {
    border: none;
    padding: 0;
    min-height: 28px;
    background: transparent;
    font-size: 12px;
    color: var(--accent);
  }
  .text-action:hover:not(:disabled) { text-decoration: underline; background: transparent; }
  .trace-summary {
    display: flex;
    align-items: center;
    justify-content: space-between;
    flex-wrap: wrap;
    gap: 8px;
    margin-bottom: 12px;
  }
  .trace-summary .status { margin: 0; }

  .viewer {
    isolation: isolate;
    display: flex;
    flex-direction: column;
    overflow: hidden;
    min-height: 0;
    min-width: 0;
  }
  .viewer-header { border-bottom: 1px solid var(--line); background: var(--bg-1); }
  .tabs {
    display: flex;
    padding-inline: var(--space);
    gap: clamp(4px, 1.25vw, 22px);
  }
  .tab-btn {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 7px;
    padding: 0 6px;
    height: 48px;
    background: transparent;
    border: 0;
    border-radius: 0;
    color: var(--muted);
  }
  .tab-btn.active { color: var(--accent); box-shadow: inset 0 -2px currentColor; }
  .tab-btn:hover:not(:disabled):not(.active) { background: var(--bg-2); color: var(--text); }
  .tab-btn:focus-visible { outline-offset: -3px; }
  .tab-panel {
    display: none;
    gap: var(--space);
    align-content: start;
    padding: var(--space);
    overflow: auto;
    min-width: 0;
    scrollbar-width: thin;
  }
  .viewer .tab-panel.active { display: grid; flex: 1 1 auto; min-height: 0; }
  .subpanel {
    min-width: 0;
    min-height: 0;
    border: 1px solid var(--line);
    border-radius: 10px;
    padding: 12px 15px 15px;
    background: var(--bg-1);
  }
  .panel-header-row {
    display: flex;
    align-items: center;
    min-height: 28px;
    gap: 8px;
    margin-bottom: 8px;
  }
  .panel-header-row.panel-drag-handle { cursor: grab; user-select: none; }
  .panel-header-row.panel-drag-handle:active { cursor: grabbing; }
  .panel-header-title { min-width: 0; overflow-wrap: anywhere; }
  .panel-collapse-btn {
    margin-left: auto;
    width: 28px;
    min-height: 28px;
    padding: 0;
    flex: none;
    display: grid;
    place-items: center;
    border: 0;
    background: transparent;
    color: var(--muted);
  }
  .panel-collapse-btn::before {
    content: '';
    width: 6px;
    height: 6px;
    border: solid currentColor;
    border-width: 0 1.6px 1.6px 0;
    transform: translateY(-2px) rotate(45deg);
  }
  .panel-collapse-btn.is-collapsed::before { transform: rotate(-45deg); }
  .collapsible-panel.is-collapsed > :not(.panel-header-row) { display: none !important; }
  .collapsible-panel.is-collapsed {
    min-height: 0 !important;
    height: auto !important;
    display: block;
    align-self: start;
  }
  .is-collapsed .panel-header-row { margin: 0; }
  .dashboard-layout-root {
    --dashboard-columns: 2;
    grid-template-columns: repeat(var(--dashboard-columns), minmax(0, 1fr));
    grid-auto-flow: row;
    grid-auto-rows: max-content;
    gap: var(--space);
    align-items: stretch;
    position: relative;
  }
  .controls-dashboard-root { display: grid; gap: 0; }

  .dashboard-layout-root > .dashboard-panel {
    min-width: 0;
    grid-column: span 1;
    align-self: stretch;
  }

  .dashboard-layout-root > .dashboard-panel[data-layout-span='full'] {
    grid-column: 1 / -1;
  }

  .dashboard-layout-root > .dashboard-static {
    min-width: 0;
    grid-column: 1 / -1;
  }

  .dashboard-panel.is-dragging {
    opacity: 0.62;
  }

  .dashboard-panel.dashboard-row-sized {
    min-height: var(--dashboard-row-height);
  }

  .dashboard-row-resize-handle {
    position: absolute;
    height: 14px;
    cursor: ns-resize;
    touch-action: none;
    z-index: 1;
    border: 0;
    background: transparent;
    box-shadow: none;
  }

  .dashboard-row-resize-handle::before {
    content: '';
    position: absolute;
    left: 50%;
    top: 50%;
    width: 18px;
    height: 6px;
    transform: translate(-50%, -50%);
    border-radius: 0;
    background:
      radial-gradient(circle, var(--border) 0 1.4px, transparent 1.5px)
      center / 6px 6px repeat-x;
  }

  .dashboard-row-resize-handle:hover::before {
    background:
      radial-gradient(circle, var(--accent) 0 1.5px, transparent 1.6px)
      center / 6px 6px repeat-x;
  }

  .dashboard-row-resize-handle:active::before {
    background:
      radial-gradient(circle, var(--accent) 0 1.5px, transparent 1.6px)
      center / 6px 6px repeat-x;
  }

  .dashboard-panel.dashboard-drop-target.drop-left {
    box-shadow: inset 5px 0 0 var(--accent);
  }

  .dashboard-panel.dashboard-drop-target.drop-right {
    box-shadow: inset -5px 0 0 var(--accent);
  }

  .dashboard-panel.dashboard-drop-target.drop-above {
    box-shadow: inset 0 5px 0 var(--accent);
  }

  .dashboard-panel.dashboard-drop-target.drop-below {
    box-shadow: inset 0 -5px 0 var(--accent);
  }

  /* Repaint live readouts within their own bounds as the LCD advances. */
  .app-shell:has(#ioTab.active > #gameboyPanel:not([hidden])) :is(#simStatus, #apple2DebugBody),
  .app-shell:has(#ioTab.active > #gameboyPanel:not([hidden])) > .panel,
  #ioTab.active > #gameboyPanel:not([hidden]),
  #ioTab.active > #gameboyPanel:not([hidden]) + .io-layout {
    contain: layout paint;
  }

  .terminal-panel {
    border: 1px solid var(--line);
    border-radius: 0;
    background: var(--bg-1);
    display: grid;
    grid-template-rows: auto auto minmax(0, 1fr);
    gap: 8px;
    padding: 10px;
    min-height: min(240px, 52dvh);
    flex: 0 0 auto;
    height: 36dvh;
    max-height: calc(100% - 58px);
  }

  .terminal-resize-handle {
    position: relative;
    height: 8px;
    cursor: ns-resize;
    touch-action: none;
    border-radius: 999px;
  }

  .terminal-resize-handle::before {
    content: '';
    position: absolute;
    left: 6px;
    right: 6px;
    top: 3px;
    border-top: 1px solid var(--border);
  }

  .terminal-resize-handle:hover::before {
    border-top-color: var(--accent);
  }

  body.terminal-resizing {
    user-select: none;
    cursor: ns-resize;
  }

  .terminal-panel-header {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 10px;
  }

  .terminal-panel-header h2 {
    margin: 0;
  }

  .terminal-output {
    margin: 0;
    border: 1px solid var(--border);
    border-radius: 8px;
    background: #071421;
    color: #b5d3ef;
    font-family: var(--mono);
    font-size: 0.76rem;
    line-height: 1.35;
    padding: 8px;
    width: 100%;
    height: 100%;
    overflow: auto;
    position: relative;
    display: block;
    white-space: pre;
    word-break: break-word;
    caret-color: #dff3ff;
  }

  .terminal-output:focus {
    outline: 1px solid var(--accent);
    outline-offset: 0;
  }

  #editorTab {
    grid-template-columns: minmax(0, 1fr);
    grid-template-rows: minmax(420px, 1fr) minmax(300px, 0.8fr);
    min-height: 0;
  }

  #editorTab.active {
    min-height: 0;
    height: 100%;
  }

  #editorTab.dashboard-layout-root {
    grid-template-rows: none;
    grid-auto-rows: auto;
  }

  .editor-top-layout {
    display: grid;
    grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
    gap: 10px;
    min-height: 0;
  }

  .editor-code-panel,
  .editor-terminal-panel,
  .editor-trace-panel {
    min-height: 0;
  }

  .editor-code-panel,
  .editor-terminal-panel {
    display: grid;
    grid-template-rows: auto auto minmax(0, 1fr);
  }

  .editor-panel-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    margin-bottom: 8px;
  }

  .editor-panel-header .status {
    margin: 0;
    margin-left: auto;
    text-align: right;
  }

  .editor-vim-wrap {
    position: relative;
    min-height: 310px;
    height: 100%;
    border: 1px solid var(--line);
    border-radius: 8px;
    overflow: hidden;
    background: #061321;
  }

  .editor-vim-wrap.is-unavailable {
    background: #0a192c;
  }

  .editor-vim-canvas {
    width: 100%;
    height: 100%;
    display: block;
    min-height: 310px;
  }

  .editor-vim-input {
    position: absolute;
    left: -9999px;
    top: 0;
    width: 1px;
    height: 1px;
    opacity: 0;
    pointer-events: none;
  }

  .editor-fallback {
    position: absolute;
    inset: 0;
    margin: 0;
    min-height: 310px;
    border: 0;
    border-radius: 0;
    resize: none;
    background: #0a192c;
    color: #d9ecff;
    font-family: var(--mono);
    font-size: 0.8rem;
    line-height: 1.35;
  }

  .editor-fallback[hidden] {
    display: none;
  }

  .editor-terminal-output {
    min-height: 310px;
    height: 100%;
  }

  .ghostty-terminal-host {
    padding: 0;
    overflow: hidden;
    width: 100%;
    height: 100%;
    min-height: 0;
  }

  .ghostty-terminal-host canvas {
    width: 100%;
    height: 100%;
    display: block;
  }

  .editor-trace-panel {
    display: grid;
    grid-template-rows: auto minmax(0, 1fr);
  }

  .editor-canvas-wrap {
    width: 100%;
    min-height: 240px;
    border: 1px solid var(--line);
    border-radius: 8px;
    overflow: auto;
    background: #061321;
  }

  #componentTab {
    grid-template-rows: minmax(0, 1fr);
    min-height: 0;
  }

  #componentTab.dashboard-layout-root { grid-template-rows: none; }

  #componentTab.active {
    min-height: 0;
    height: 100%;
  }

  #componentGraphTab {
    grid-template-rows: minmax(560px, 1fr) auto;
    min-height: 0;
  }

  #componentGraphTab.active {
    display: grid;
    flex: 1 1 auto;
    min-height: 0;
  }

  #componentGraphTab.dashboard-layout-root {
    grid-template-rows: none;
    grid-auto-rows: auto;
  }

  #ioTab:has(> rhdl-gameboy:not([hidden])) :is(.io-display-panel, .io-keyboard-panel),
  #ioTab:has(> rhdl-gameboy:not([hidden])) > .dashboard-row-resize-handle {
    display: none;
  }

  #ioTab:has(> rhdl-gameboy:not([hidden])) {
    grid-auto-rows: max-content;
    align-content: start;
  }

  .memory-dumps-layout {
    display: grid;
    grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
    gap: 10px;
    align-items: stretch;
  }

  .memory-dumps-assets,
  .memory-dumps-controls {
    min-width: 0;
  }

  .memory-dumps-assets {
    display: grid;
    grid-template-rows: auto minmax(0, 1fr);
    min-height: 0;
  }

  .memory-dumps-assets h3,
  .memory-dumps-controls h3 {
    margin: 0 0 8px;
    font-size: 0.8rem;
    letter-spacing: -.015em;
    color: var(--muted);
  }

  .memory-dump-tree {
    min-height: 0;
    height: 100%;
    overflow: auto;
    border: 1px solid var(--line);
    border-radius: 8px;
    padding: 8px;
    background: var(--bg-0);
  }

  .memory-dump-tree-root,
  .memory-dump-tree-branch {
    margin: 0;
    padding-left: 14px;
    list-style: none;
  }

  .memory-dump-tree-root {
    padding-left: 0;
  }

  .memory-dump-tree details > summary {
    cursor: pointer;
    color: var(--text);
    font-size: 0.8rem;
  }

  .memory-dump-tree-file-item {
    margin: 3px 0;
  }

  .memory-dump-tree-file {
    width: 100%;
    text-align: left;
    border: 1px solid var(--line);
    border-radius: 6px;
    background: var(--bg-1);
    color: var(--text);
    font-size: 0.75rem;
    padding: 4px 8px;
  }

  .memory-dump-tree-file:hover {
    border-color: var(--accent);
  }

  .memory-dump-tree-file.selected {
    border-color: var(--accent);
    background: var(--accent-bg);
    color: var(--accent);
  }

  .memory-field {
    display: flex;
    align-items: center;
    min-width: 0;
    gap: 8px;
    flex: 1 1 178px;
  }
  .memory-field[for=memoryDumpAssetPath], #memoryDumpFile { flex-basis: 100%; }
  .memory-dumps-controls .memory-field { flex-basis: 100%; }
  .memory-dumps-controls .row button { flex: 1 1 auto; }

  @media (max-width: 1080px) {
    .memory-dumps-layout {
      grid-template-columns: 1fr;
    }
  }

  .component-layout {
    display: grid;
    grid-template-columns: minmax(300px, 0.8fr) minmax(0, 1.2fr);
    gap: 10px;
    align-items: stretch;
    min-height: 0;
    height: 100%;
  }

  .component-left,
  .component-right {
    display: grid;
    gap: 10px;
    min-height: 0;
  }

  .component-left {
    grid-template-rows: minmax(260px, 1fr) auto;
  }

  .component-right {
    grid-template-rows: minmax(0, 1fr);
  }

  .component-tree-panel,
  .component-detail-panel,
  .component-visual-panel,
  .component-signal-panel {
    min-height: 0;
  }

  .component-detail-panel {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    grid-template-rows: auto auto minmax(0, 1fr);
    height: calc(clamp(315px, 52dvh, 680px) + 65px);
    overflow: hidden;
  }

  #componentMeta, #componentSignalMeta { margin: 0 0 10px; }
  .component-code-viewer {
    min-height: 0;
    height: 100%;
  }

  .component-graph-layout {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    grid-template-rows: minmax(0, 1fr) auto;
    gap: 10px;
    min-height: 1040px;
    min-width: 0;
    height: 100%;
    overflow: auto;
  }

  .component-graph-layout .component-visual-panel {
    min-height: 1000px;
    min-width: 0;
    display: grid;
    grid-template-rows: auto auto auto minmax(0, 1fr);
  }

  .component-graph-layout .component-live-panel {
    min-height: 180px;
    display: grid;
    grid-template-rows: auto minmax(0, 1fr);
  }

  .component-graph-layout .component-visual {
    min-height: 880px;
    min-width: 0;
    max-height: none;
    height: 100%;
    overflow: hidden;
    padding: 0;
    line-height: 0;
  }

  .component-graph-layout .component-visual > canvas {
    display: block;
    vertical-align: top;
  }

  .component-graph-layout .component-live-signals {
    max-height: none;
    height: 100%;
  }

  .component-visual-panel {
    min-height: 1000px;
    min-width: 0;
    display: grid;
    grid-template-rows: auto auto auto minmax(0, 1fr);
  }

  .component-live-panel {
    min-height: 180px;
    display: grid;
    grid-template-rows: auto minmax(0, 1fr);
  }

  .component-visual-panel .component-visual {
    min-height: 880px;
    min-width: 0;
    max-height: none;
    height: 100%;
    overflow: hidden;
    padding: 0;
    line-height: 0;
  }

  .component-visual-panel .component-visual > canvas {
    display: block;
    vertical-align: top;
  }

  .component-live-panel .component-live-signals {
    max-height: none;
    height: 100%;
  }

  .component-graph-controls {
    align-items: center;
    margin-bottom: 8px;
  }

  .component-graph-controls .status {
    margin-left: auto;
    white-space: nowrap;
  }

  .component-signal-scroll {
    max-height: 36vh;
    overflow: auto;
    border: 1px solid var(--line);
    border-radius: 8px;
    margin-bottom: 10px;
  }

  .component-connection-scroll {
    max-height: 28vh;
    overflow: auto;
    border: 1px solid var(--line);
    border-radius: 8px;
  }

  #canvasWrap canvas, .editor-canvas-wrap canvas { display: block; max-width: 100%; }
  #canvasWrap {
    width: 100%;
    height: clamp(300px, 41vh, 500px);
    min-height: 300px;
    border: 1px solid var(--line);
    border-radius: 6px;
    overflow: auto;
  }
  #ioTab.dashboard-layout-root {
    grid-template-columns: minmax(0, 1.8fr) minmax(300px, 1fr);
  }
  .io-display-panel {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    grid-template-rows: auto auto minmax(0, 1fr);
  }
  .io-display-panel .io-toggle-row { margin-bottom: 12px; }
  .toggle-pill {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    font-size: 12px;
    min-height: 25px;
    color: var(--text);
    cursor: pointer;
    margin-right: 6px;
  }
  .hires-canvas, .screen-output {
    width: 100%;
    min-width: 0;
    min-height: 0;
    margin: 0;
    background: #060c15;
    border: 1px solid var(--line);
    border-radius: 6px;
    align-self: center;
  }
  .hires-canvas {
    aspect-ratio: 280 / 192;
    max-height: max(260px, calc(100dvh - 255px));
    object-fit: contain;
    image-rendering: pixelated;
  }
  .screen-output {
    height: 100%;
    min-height: 300px;
    padding: 10px;
    overflow: auto;
    white-space: pre;
    font: 450 13px/1.35 var(--mono);
    color: #b1f6cd;
  }
  .io-debug-panel {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    align-content: start;
    grid-template-rows: auto auto auto;
  }
  .io-debug-panel rhdl-apple2-debug { display: block; overflow: auto; max-height: 51dvh; }
  .io-debug-panel .status { margin-top: 12px; }
  .io-event-log { display: grid; grid-template-rows: auto minmax(0, 1fr); }
  #eventLog {
    margin: 0;
    min-height: 120px;
    height: 100%;
    max-height: 235px;
    padding: 10px;
    overflow: auto;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
    color: var(--muted);
    background: var(--bg-0);
    border-radius: 6px;
    border: 1px solid var(--line);
    font: 425 12px/1.55 var(--mono);
  }
  #memoryTab .row input[type="text"] { width: auto; min-width: 0; flex: 1 1 105px; }
  #memoryTab .row { flex-wrap: wrap; }
  .memory-split { min-width: 0; }
  .memory-dump-tree { max-height: 360px; }
  .memory-dump-tree-file { white-space: normal; overflow-wrap: anywhere; }
  .editor-code-panel, .editor-terminal-panel, .editor-trace-panel { min-width: 0; }
  .editor-code-panel { grid-template-columns: minmax(0,1fr); }
  .editor-terminal-panel { grid-template-rows: auto minmax(0, 1fr); }
  .editor-panel-header { flex-wrap: wrap; }
  #editorStatus { margin: 0 0 9px; }
  .editor-panel-header .status { flex: 1 1 180px; }
  .terminal-panel-header .status { margin: 0; }
`;
