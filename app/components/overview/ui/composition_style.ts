export const COMPOSITION_STYLE = `
  .viewer { container-name: simulator; }
  #ioTab { gap: 12px; grid-template-columns: minmax(0, .95fr) minmax(0, 1.05fr); }
  #systemViews, #systemEmpty, #ioTab > .span-row { grid-column: 1 / -1; }
  #systemViews, #systemViews > div, #systemViews label, .panel-heading, .panel-tool {
    display: flex; align-items: center; gap: 6px;
  }
  #systemViews, #systemViews > div { flex-wrap: wrap; }
  #systemViews { font: 500 12px/1.4 var(--ui); gap: 10px 14px; color: var(--muted); }
  #systemViews span { margin-right: 4px; }
  #systemViews > div + div { padding-inline-start: 14px; border-left: 1px solid var(--line); }
  #systemViews label {
    cursor: pointer; border: 1px solid var(--line); border-radius: 6px;
    min-height: 32px; padding: 4px 10px; background: var(--bg-1); white-space: nowrap;
  }
  #systemViews input { width: 14px; height: 14px; margin: 0; cursor: inherit; accent-color: var(--primary); }
  #systemViews label:has(:checked) { border-color: color-mix(in srgb, var(--accent) 48%, var(--line)); background: color-mix(in srgb, var(--accent-bg) 40%, var(--bg-1)); color: var(--text); }
  #systemViews label:hover:not(:has(:disabled)) { border-color: var(--accent); }
  #systemViews label:has(:disabled) { opacity: .62; cursor: default; }
  #systemIO, #systemMonitors, #systemDiagramPanel, #systemSchematic { min-width: 0; display: flex; flex-direction: column; gap: 9px; }
  #systemDiagramPanel, #systemSchematic { gap: 0; }
  #systemMonitors > section { flex: 1; }
  #systemMonitors { min-height: 316px; }
  #systemIO .io-display-panel { flex: 1; min-height: max(264px, calc(var(--panel-height) - 84px)); }
  #systemIO.span-row .io-display-panel { min-height: clamp(330px, 57vh, 840px); }
  #systemIO:has(#systemController[hidden]):has(#systemSound[hidden]) .io-display-panel { min-height: var(--panel-height); }
  #ioTab:not(.is-inset) #systemIO .io-display-panel:has(#processorDisplay:not([hidden])) {
    min-height: max(470px, var(--panel-height));
  }
  #systemIO .io-keyboard-panel { min-height: 46px; padding: 6px 12px; border: 0; }
  #systemIO .keyboard-hint { text-wrap: balance; }
  #systemIO .board-heading, #systemMap .board-heading, .panel-heading {
    background: var(--bg-1); padding: 4px 9px 4px 14px; min-height: 38px; gap: 6px;
    border-bottom: 1px solid var(--line); align-items: center; justify-content: start; flex-wrap: wrap;
  }
  #systemIO .board-heading h2, #systemMap h2, #ioTab .panel-heading h2 {
    display: flex; align-items: center; gap: 7px; margin: 0 auto 0 0; color: var(--text); font: 580 13px/1.4 var(--ui);
  }
  #ioTab :is(.panel-heading,.board-heading) h2::before {
    content: ''; width: 16px; height: 16px; flex-shrink: 0; background: var(--accent);
    mask: var(--panel-icon) center / 100% no-repeat;
  }
  #systemDisplay { --panel-icon: url("data:image/svg+xml,%3Csvg viewBox='0 0 24 24' fill='none' stroke='black' stroke-width='1.7' xmlns='http://www.w3.org/2000/svg'%3E%3Crect x='2' y='4' width='20' height='13' rx='2'/%3E%3Cpath d='M8 21h8m-4-4v4'/%3E%3C/svg%3E"); }
  #systemController { --panel-icon: url("data:image/svg+xml,%3Csvg viewBox='0 0 24 24' fill='none' stroke='black' stroke-width='1.7' xmlns='http://www.w3.org/2000/svg'%3E%3Cpath d='M2 5h20v14H2z M5 9h1m3 0h1m3 0h1m3 0h1 M5 12h1m3 0h1m3 0h1m3 0h1 M8 15h8'/%3E%3C/svg%3E"); }
  #systemDiagramPanel { --panel-icon: url("data:image/svg+xml,%3Csvg viewBox='0 0 24 24' fill='none' stroke='black' stroke-width='1.7' xmlns='http://www.w3.org/2000/svg'%3E%3Cpath d='M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z'/%3E%3C/svg%3E"); }
  #systemSchematic { --panel-icon: url("data:image/svg+xml,%3Csvg viewBox='0 0 24 24' fill='none' stroke='black' stroke-width='1.7' xmlns='http://www.w3.org/2000/svg'%3E%3Cpath d='M2 3h7v6H2zM15 15h7v6h-7zM5 9v9h10M9 6h9v9'/%3E%3C/svg%3E"); }
  #systemIO .io-keyboard-panel .ui-icon { display: none; }
  #inputName { color: var(--muted); font-size: 11.5px; }
  #ioTab .panel-tool { min-height: 28px; width: 28px; padding: 0; color: var(--muted); justify-content: center; border-color: transparent; background: transparent; }
  #ioTab .panel-tool:hover { background: var(--hover); color: var(--text); }
  #systemMap { flex: 1; }
  #systemDiagramPanel:has(#systemMap[hidden]) { min-height: var(--panel-height); }
  #diagramHeading { border: 1px solid var(--line); border-bottom: 0; border-radius: 10px 10px 0 0; }
  #systemDiagram { height: calc(var(--panel-height) - 38px); flex: 1; min-height: 350px; }
  #systemSchematic [data-embedded-schematic] { display: grid; min-width: 0; min-height: 305px; flex: 1; }
  #systemSchematic.span-row [data-embedded-schematic] { min-height: min(65vh,650px); }
  #ioTab:not(.show-diagram) #systemActivity, #ioTab.is-inset > :not(.inset-tools,#systemIO),
  #ioTab.is-inset #systemIO > :not(#systemDisplay,#gameboyPanel) { display: none; }
  #ioTab.is-inset #systemIO .io-display-panel:not([hidden]) { min-height: 0; }
  #ioTab.is-inset:not([data-runner="gameboy"]) #systemIO, #ioTab.is-inset:not([data-runner="gameboy"]) #systemDisplay { display: flex; min-height: 0; }
  #systemEmpty { padding: 40px 12px; display: grid; justify-items: center; gap: 12px; }
  #systemEmpty span { font-size: 13px; color: var(--muted); }
  /* Give the additional live views a second row without growing the board to fill the page. */
  @container simulator (min-width: 901px) {
    #ioTab.stacked-views:not(.is-inset) {
      --panel-height: clamp(350px, calc(100dvh - 520px), 510px);
      gap: 10px;
    }
    #ioTab.stacked-views #systemIO { gap: 7px; }
    #ioTab.stacked-views #systemIO:not(.span-row) .io-display-panel {
      min-height: 175px;
    }
    #ioTab.stacked-views :is(.panel-heading,.board-heading) { min-height: 32px; padding-block: 2px; }
    #ioTab.stacked-views #systemController .io-keyboard-panel { min-height: 40px; padding-block: 3px; }
    #ioTab.stacked-views #systemSound { min-height: 68px; }
    #ioTab.stacked-views #systemDiagram { min-height: 307px; height: calc(var(--panel-height) - 34px); }
    #ioTab.stacked-views .map-info { min-height: 55px; padding: 6px 11px; gap: 7px; }
    #ioTab.stacked-views .map-info p { font-size: 12px; line-height: 1.3; margin-top: 2px; }
    #ioTab.stacked-views .board-grid {
      grid-template-rows: repeat(6,minmax(39px,1fr));
      --gap: clamp(3px, .8cqw, 7px);
    }
    #ioTab.stacked-views .board-grid .device {
      margin-block: 3px; padding-block: 1px; row-gap: 0;
      grid-template-rows: auto auto; min-height: 0;
    }
    #ioTab.stacked-views .board-grid .device strong { font-size: 12px; }
    #ioTab.stacked-views .board-grid .device span { font-size: 10.5px; }
    #ioTab.stacked-views .device-history { height: 11px; }
    #ioTab.stacked-views #systemSchematic:not(.span-row) [data-embedded-schematic] { min-height: 258px; }
    #ioTab.stacked-views #systemMonitors { min-height: 298px; }
    #ioTab.stacked-views #systemMonitors > section { min-height: 144px; }
    #ioTab.stacked-views .live-preview { min-height: 142px; }
  }
  @container simulator (max-width: 900px) {
    #ioTab { grid-template-columns: minmax(0, 1fr); }
    #systemViews > div + div { border: 0; padding-left: 0; }
    #systemViews > div { row-gap: 5px; }
    #systemViews span { width: 61px; }
    #systemViews label { padding-inline: 8px; }
  }
  @container simulator (max-width: 510px) {
    #systemViews > div { display: grid; grid-template-columns: 1fr 1fr; width: 100%; }
    #systemViews span { grid-column: 1 / -1; width: auto; }
    #systemViews label { font-size: 12px; }
    #systemViews > div:first-child { grid-template-columns: repeat(3,auto); }
    #systemViews > div:first-child label { padding-inline: 5px; justify-content: center; gap: 4px; }
    #systemMap .board-key { display: none; }
    #systemIO .board-heading { gap: 3px; }
  }
`;
