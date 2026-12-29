// The dashboard flattens these panels at startup. Scope layout to the graph
// tab so both nested and user-arranged dashboard panels share the same rules.
export const schematicStyle = `
#componentGraphTab {
  align-content: start;
  min-height: 0;
  min-width: 0;
}
#componentGraphTab.dashboard-layout-root.active { grid-auto-rows: max-content; }
#componentGraphTab .component-graph-layout,
#componentGraphTab .component-visual-panel {
  min-width: 0;
  min-height: 0;
  height: auto;
}
#componentGraphTab .component-visual-panel {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  grid-template-rows: auto auto max-content auto;
  container-type: inline-size;
}
#componentGraphTab .component-visual {
  width: 100%;
  min-width: 0;
  min-height: 0;
  height: clamp(320px, 57dvh, 860px);
  overflow: hidden;
  padding: 0;
  border: 1px solid var(--line);
  border-radius: 8px;
  background: var(--bg-0) radial-gradient(color-mix(in srgb, var(--muted) 20%, transparent) .75px, transparent .95px) 0 0 / 20px 20px;
  line-height: normal;
}
#componentGraphTab .component-visual-panel.dashboard-row-sized {
  grid-template-rows: auto auto minmax(260px, 1fr) auto;
  min-height: var(--dashboard-row-height);
}
#componentGraphTab .component-visual-panel.dashboard-row-sized .component-visual { height: 100%; }
#componentGraphTab .component-visual-panel.collapsed { grid-template-rows: auto; min-height: 0; }
#componentVisual [data-schematic-layer=drawing][title]:not([title=""]):not(:active) { cursor: pointer; }
#componentVisual .schematic-status {
  position: absolute;
  inset: 0;
  display: grid;
  place-items: center;
  color: var(--muted);
  background: var(--bg-0);
  font: 13px var(--mono, monospace);
}
#componentVisual canvas { touch-action: none; }
#componentVisual [data-schematic-layer=drawing] { cursor: grab; }
#componentVisual [data-schematic-layer=drawing]:active { cursor: grabbing; }
#componentVisual [data-schematic-layer=drawing]:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: -2px;
}
#componentVisual [data-schematic-layer=overview] {
  position: absolute;
  right: 12px;
  bottom: 12px;
  width: 156px;
  height: 106px;
  cursor: crosshair;
  border-radius: 5px;
  border: 1px solid var(--line);
  background: color-mix(in srgb, var(--bg-0) 95%, transparent);
}
#ioTab.is-inset ~ #componentGraphTab [data-schematic-layer=overview] {
  top: 12px;
  bottom: auto;
}
#componentGraphTab .schematic-ready #componentGraphMeta,
#componentGraphTab .schematic-ready #componentGraphFocusPath,
#componentGraphTab [hidden] { display: none; }
#componentGraphTab .component-graph-controls, #componentGraphTab .schematic-search,
#componentGraphTab .schematic-actions, #componentGraphTab .schematic-probe {
  display: flex;
  align-items: center;
  gap: 6px;
}
#componentGraphTab .component-graph-controls {
  flex-wrap: wrap;
  padding: 0;
  margin: 4px 0 10px;
}
#componentGraphTab .component-graph-controls :is(input,button,select),
#componentGraphTab .schematic-probe button {
  min-height: 34px;
  padding: 5px 10px;
  border-radius: 6px;
  font: 500 13px var(--ui, system-ui);
  white-space: nowrap;
  width: auto;
  min-width: 0;
}
#componentGraphTab .schematic-search {
  min-width: 0;
  flex: 1 1 210px;
  margin-right: 4px;
}
#componentGraphTab .component-graph-controls .schematic-modules {
  width: 106px;
  cursor: pointer;
}
#componentGraphTab .schematic-search input {
  flex: 1;
  background: var(--bg-0);
  color: var(--text);
  border: 1px solid var(--line);
  font-family: var(--mono, monospace);
}
#componentGraphTab :is(#componentGraphZoomInBtn, #componentGraphZoomOutBtn) {
  font: 500 18px/1 var(--mono, monospace);
  min-width: 34px;
}
#componentGraphTab .schematic-actions [data-scale] {
  width: 5ch;
  text-align: center;
  color: var(--muted);
  font: 500 12px var(--mono, monospace);
}
#componentGraphTab .schematic-actions [data-trace][aria-pressed=true] {
  color: var(--accent);
  border-color: var(--accent);
}
#componentGraphTab .schematic-probe {
  min-width: 0;
  padding-top: 9px;
  font: 500 12px var(--mono, monospace);
  color: var(--muted);
  min-height: 43px;
  flex-wrap: wrap;
}
#componentGraphTab .schematic-probe strong {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--text);
}
#componentGraphTab .schematic-probe output {
  color: var(--accent);
  overflow-wrap: anywhere;
  max-width: 100%;
}
#componentGraphTab .schematic-probe [data-info] { margin-right: auto; }
#componentGraphTab .component-live-panel, #componentGraphTab .component-connection-panel {
  min-width: 0;
  min-height: 0;
  overflow: hidden;
}
#componentGraphTab .component-live-signals, #componentGraphTab .component-connection-scroll {
  max-height: 280px;
  min-height: 0;
  overflow: auto;
  height: auto;
}
@container (max-width: 720px) {
  /* Keep the key above the live board display on a narrow screen. */
  #ioTab.is-inset ~ #componentGraphTab [data-schematic-layer=legend] {
    transform: translateY(calc(42px - 100%));
  }
  #componentGraphTab .schematic-search { flex-basis: 100%; margin-right: 0; }
  #componentGraphTab .component-graph-controls { gap: 5px; }
  #componentGraphTab .schematic-actions { flex: 1; }
  #componentGraphTab .schematic-actions [data-trace] { margin-left: auto; }
}
@container (max-width: 530px) {
  #componentVisual [data-schematic-layer=overview] { display: none; }
  #componentGraphTab .component-graph-controls :is(input,button,select),
  #componentGraphTab .schematic-probe button { padding: 5px 7px; font-size: 12px; min-height: 38px; }
  #componentGraphTab .component-graph-controls { flex-wrap: wrap; }
  #componentGraphTab .component-graph-controls .schematic-modules { width: 90px; }
  #componentGraphTab .schematic-actions { display: contents; }
  #componentGraphTab .schematic-actions [data-trace] { order: -1; }
  #componentGraphTab .schematic-search { flex-basis: calc(100% - 90px); order: -2; }
  #componentGraphTab .schematic-actions [data-scale] { margin-left: auto; }
  #componentGraphTab .component-visual { height: clamp(312px, 49dvh, 580px); }
}
@container (max-width: 390px) {
  #componentGraphTab .component-graph-controls:has(.schematic-modules) [data-scale] { display: none; }
  #componentGraphTab .component-graph-controls .schematic-modules { flex: 1 1 80px; }
}
@container (max-width: 310px) {
  #componentGraphTab .component-graph-controls button { padding-inline: 5px; }
  #componentGraphTab .schematic-actions [data-scale] { width: 4ch; }
}
`;
