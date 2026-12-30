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
:is(#componentGraphTab,[data-embedded-schematic]) .component-visual-panel {
  min-width: 0;
  min-height: 0;
  height: auto;
}
:is(#componentGraphTab,[data-embedded-schematic]) .component-visual-panel {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  grid-template-rows: auto auto max-content auto;
  container-type: inline-size;
}
:is(#componentGraphTab,[data-embedded-schematic]) .component-visual {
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
:is(#componentGraphTab,[data-embedded-schematic]) .component-visual-panel.dashboard-row-sized {
  grid-template-rows: auto auto minmax(260px, 1fr) auto;
  min-height: var(--dashboard-row-height);
}
:is(#componentGraphTab,[data-embedded-schematic]) .component-visual-panel.dashboard-row-sized .component-visual { height: 100%; }
:is(#componentGraphTab,[data-embedded-schematic]) .component-visual-panel.is-collapsed { grid-template-rows: auto; min-height: 0; }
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
  top: 12px;
  width: 160px;
  height: 94px;
  cursor: crosshair;
  border-radius: 5px;
  border: 1px solid var(--line);
  background: color-mix(in srgb, var(--bg-0) 95%, transparent);
}
#ioTab.is-inset ~ #componentGraphTab [data-schematic-layer=overview] {
  top: 12px;
  bottom: auto;
}
:is(#componentGraphTab,[data-embedded-schematic]) .schematic-ready #componentGraphMeta,
:is(#componentGraphTab,[data-embedded-schematic]) .schematic-ready #componentGraphFocusPath,
:is(#componentGraphTab,[data-embedded-schematic]) [hidden] { display: none; }
:is(#componentGraphTab,[data-embedded-schematic]) .component-graph-controls, #componentGraphTab .schematic-search,
:is(#componentGraphTab,[data-embedded-schematic]) .schematic-actions, :is(#componentGraphTab,[data-embedded-schematic]) .schematic-probe {
  display: flex;
  align-items: center;
  gap: 6px;
}
:is(#componentGraphTab,[data-embedded-schematic]) .component-graph-controls {
  flex-wrap: wrap;
  padding: 0;
  margin: 4px 0 10px;
}
:is(#componentGraphTab,[data-embedded-schematic]) .component-graph-controls :is(input,button,select),
:is(#componentGraphTab,[data-embedded-schematic]) .schematic-probe button {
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
:is(#componentGraphTab,[data-embedded-schematic]) .component-graph-controls .schematic-modules {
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
:is(#componentGraphTab,[data-embedded-schematic]) .schematic-actions [data-scale] {
  min-width: 5ch;
  text-align: center;
  color: var(--muted);
  font: 500 12px var(--mono, monospace);
}
:is(#componentGraphTab,[data-embedded-schematic]) .schematic-actions [data-trace][aria-pressed=true] {
  color: var(--accent);
  border-color: var(--accent);
}
:is(#componentGraphTab,[data-embedded-schematic]) .schematic-probe {
  min-width: 0;
  padding-top: 9px;
  font: 500 12px var(--mono, monospace);
  color: var(--muted);
  min-height: 43px;
  flex-wrap: wrap;
}
:is(#componentGraphTab,[data-embedded-schematic]) .schematic-probe strong {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--text);
}
:is(#componentGraphTab,[data-embedded-schematic]) .schematic-probe output {
  color: var(--accent);
  overflow-wrap: anywhere;
  max-width: 100%;
}
:is(#componentGraphTab,[data-embedded-schematic]) .schematic-probe [data-info] { margin-right: auto; }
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
  :is(#componentGraphTab,[data-embedded-schematic]) .component-graph-controls { gap: 5px; }
  :is(#componentGraphTab,[data-embedded-schematic]) .schematic-actions { flex: 1; }
  :is(#componentGraphTab,[data-embedded-schematic]) .schematic-actions [data-trace] { margin-left: auto; }
}
@container (max-width: 530px) {
  #componentVisual [data-schematic-layer=overview] { width: 96px; height: 56px; top: 7px; right: 7px; }
  :is(#componentGraphTab,[data-embedded-schematic]) .component-graph-controls :is(input,button,select),
  :is(#componentGraphTab,[data-embedded-schematic]) .schematic-probe button { padding: 5px 7px; font-size: 12px; min-height: 38px; }
  :is(#componentGraphTab,[data-embedded-schematic]) .component-graph-controls { flex-wrap: wrap; }
  :is(#componentGraphTab,[data-embedded-schematic]) .component-graph-controls .schematic-modules { width: 90px; }
  :is(#componentGraphTab,[data-embedded-schematic]) .schematic-actions { display: contents; }
  :is(#componentGraphTab,[data-embedded-schematic]) .schematic-actions [data-trace] { order: -1; }
  #componentGraphTab .schematic-search { flex-basis: calc(100% - 90px); order: -2; }
  :is(#componentGraphTab,[data-embedded-schematic]) .schematic-actions [data-scale] { margin-left: auto; }
  :is(#componentGraphTab,[data-embedded-schematic]) .component-visual { height: clamp(312px, 49dvh, 580px); }
}
@container (max-width: 390px) {
  :is(#componentGraphTab,[data-embedded-schematic]) .component-graph-controls:has(.schematic-modules) [data-scale] { display: none; }
  :is(#componentGraphTab,[data-embedded-schematic]) .component-graph-controls .schematic-modules { flex: 1 1 80px; }
}
@container (max-width: 310px) {
  :is(#componentGraphTab,[data-embedded-schematic]) .component-graph-controls button { padding-inline: 5px; }
  :is(#componentGraphTab,[data-embedded-schematic]) .schematic-actions [data-scale] { width: 4ch; }
}
#componentVisual [data-schematic-layer=outlines] {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  pointer-events: none;
}
.component-visual-panel .schematic-toggle {
  display: inline-flex;
  gap: 7px;
  align-items: center;
  color: var(--muted);
  background: none;
  border: none;
  white-space: nowrap;
  font: 500 12px var(--ui, system-ui);
  padding: 4px 7px;
  margin-left: auto;
  min-height: 28px;
}
.component-visual-panel .schematic-toggle + .panel-collapse-btn { margin-left: 3px; }
.component-visual-panel .schematic-toggle:hover { color: var(--text); }
.schematic-track {
  display: flex;
  width: 28px;
  height: 16px;
  align-items: center;
  border-radius: 10px;
  background: var(--muted);
}
.schematic-track::after {
  content: "";
  display: block;
  width: 12px;
  height: 12px;
  border-radius: 50%;
  background: #fff;
  margin: 2px;
}
.schematic-toggle[aria-checked=true] .schematic-track { background: #275be8; }
.schematic-toggle[aria-checked=true] .schematic-track::after { margin-left: 14px; }
.schematic-ready #componentGraphTitle {
  min-width: 0;
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
}
.schematic-key {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px;
}
#componentGraphTab .schematic-key [data-outline] {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  color: var(--muted);
  background: none;
  border: 0;
  font: 500 11px var(--ui, system-ui);
  padding-inline: 4px;
}
.schematic-key [data-outline]::before {
  content: "";
  width: 14px;
  height: 9px;
  border-radius: 2px;
  border: 1px solid var(--accent);
}
.schematic-key [data-outline=micro]::before {
  border: 1px dashed light-dark(#087358, #4cdbb1);
}
.schematic-key [data-outline][aria-pressed=false]::before { border-color: var(--muted); opacity: .5; }
.schematic-key [data-outline][aria-pressed=false] { text-decoration: line-through; }
#systemSchematic [data-embedded-schematic] { contain: size; grid-template-rows: minmax(0, 1fr); }
#systemSchematic [data-embedded-schematic] .component-visual-panel {
  height: 100%;
  min-height: 0;
  grid-template-columns: auto minmax(0, 1fr);
  grid-template-rows: auto minmax(88px, 1fr) auto;
  padding: 5px 9px;
  border: 0;
  border-radius: 0;
}
#systemSchematic .schematic-ready .panel-header-row { margin: 0 0 4px; cursor: default; }
#systemSchematic .schematic-ready .component-graph-controls { justify-content: end; }
#systemSchematic .schematic-ready .schematic-actions { display: contents; }
#systemSchematic .schematic-ready :is(.component-visual,.schematic-probe) { grid-column: 1 / -1; }
#systemSchematic [data-embedded-schematic] .component-visual-panel .component-visual {
  height: 100%;
  min-height: 0;
}
#systemSchematic [data-embedded-schematic] .component-visual-panel .schematic-search,
#systemSchematic [data-embedded-schematic] .schematic-ready :is(.schematic-modules,#componentGraphTopBtn,#componentGraphUpBtn,
  .panel-collapse-btn,#componentGraphTitle,#componentGraphResetViewBtn,[data-trace],.schematic-key,[data-locate],[data-source],[data-info]) { display: none; }
#systemSchematic [data-embedded-schematic] .schematic-ready .component-graph-controls { margin: 0 0 3px; flex-wrap: nowrap; }
#systemSchematic [data-embedded-schematic] .schematic-ready .component-graph-controls button,
#systemSchematic [data-embedded-schematic] .schematic-ready .schematic-probe button { min-height: 26px; padding: 3px 7px; }
#systemSchematic [data-embedded-schematic] .schematic-ready .schematic-probe { min-height: 29px; padding: 3px 0; }
#systemSchematic [data-embedded-schematic] #componentVisual [data-schematic-layer=overview] {
  right: 7px;
  top: 7px;
  width: 100px;
  height: 58px;
}
@container (max-width: 720px) {
  .schematic-key { width: 100%; }
  .schematic-ready .schematic-toggle .full-label { display: none; }
  .schematic-ready .schematic-toggle span::first-letter { text-transform: uppercase; }
}
`;
