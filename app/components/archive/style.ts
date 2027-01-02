// SPDX-License-Identifier: MIT
// The archive lives alongside the simulator shell. Its own viewport can
// scroll even when the simulator has locked the body for a compact drawer.
export const ARCHIVE_STYLE = String.raw`
  #hardwareArchive {
    --archive-bg: #0c141e;
    --archive-header: #0e1823;
    --archive-panel: #162433;
    --archive-track: #0a1520;
    --archive-edge: #364b60;
    --archive-divider: #273544;
    --archive-muted: #9aaec4;
    --archive-label: #cfdcec;
    --archive-accent: #72e7c6;
    --archive-selected: #173935;
    --archive-selected-edge: #2f6167;
    --archive-button: #72e7c6;
    --archive-button-hover: #a7ffe1;
    --archive-button-text: #0a2020;
    position: fixed; inset: 0; overflow: auto; overscroll-behavior: contain;
    background: var(--archive-bg); color: var(--text); font: 500 14px/1.5 var(--ui);
    font-variant-numeric: tabular-nums;
  }
  body:not(.theme-shenzhen) #hardwareArchive {
    --archive-bg: var(--bg-0);
    --archive-header: var(--bg-1);
    --archive-panel: var(--bg-1);
    --archive-track: #e1e8ee;
    --archive-edge: var(--border);
    --archive-divider: var(--line);
    --archive-muted: var(--muted);
    --archive-label: var(--text);
    --archive-accent: #00634f;
    --archive-selected: #d4eee8;
    --archive-selected-edge: #86bfb2;
    --archive-button: #036e5a;
    --archive-button-hover: #005647;
    --archive-button-text: #fff;
  }
  #hardwareArchive[hidden], #archiveBack[hidden] { display: none; }
  .archive-wrap { max-width: 1650px; margin-inline: auto; padding-inline: clamp(16px,3.1vw,48px); }
  .archive-head { border-bottom: 1px solid var(--archive-divider); background: var(--archive-header); }
  .archive-head .archive-wrap, .archive-brand, .archive-actions { display: flex; align-items: center; gap: 12px; }
  .archive-head .archive-wrap { min-height: 76px; justify-content: space-between; }
  .archive-brand { font-size: 18px; font-weight: 550; letter-spacing: -.03em; }
  .archive-brand svg { color: var(--archive-accent); flex: none; }
  .archive-brand b { font-size: 21px; font-weight: 740; letter-spacing: .02em; }
  .archive-brand span {
    padding-left: 16px; margin-left: 3px; border-left: 1px solid var(--archive-edge);
    color: var(--archive-label);
  }
  .archive-actions button, .archive-files a {
    display: inline-flex; align-items: center; justify-content: center; gap: 8px;
    border-radius: 7px; padding: 10px 12px; font: 560 13px/1.25 var(--ui);
    color: var(--archive-label); text-decoration: none; white-space: nowrap;
  }
  #archiveBack { background: transparent; border-color: transparent; }
  #archiveBack .ui-icon { transform: rotate(180deg); }
  #archiveBack:hover:not(:disabled), #archiveSystems a:hover, .archive-files a:hover,
  #archiveInspect button:hover:not(:disabled) { background: var(--hover); color: var(--text); }
  #archiveOpen { font-size: 14px; font-weight: 610; gap: 12px; padding: 11px 16px; }
  #hardwareArchive .archive-primary {
    color: var(--archive-button-text); background: var(--archive-button); border-color: transparent;
  }
  #hardwareArchive .archive-primary:hover:not(:disabled) {
    color: var(--archive-button-text); background: var(--archive-button-hover);
  }
  .archive-layout {
    display: grid; gap: clamp(20px,2.6vw,40px); padding-block: 36px;
    grid-template-columns: clamp(185px,16vw,224px) minmax(0,1fr) clamp(240px,20vw,296px);
  }
  #archiveSystems { padding-right: clamp(12px,1.6vw,27px); border-right: 1px solid var(--archive-divider); }
  .archive-layout h2, .archive-meter span {
    font: 580 11px/1.3 var(--mono); color: var(--archive-muted); text-transform: uppercase; letter-spacing: .075em;
  }
  #archiveSystems h2 { margin: 5px 0 13px; padding-left: 11px; }
  #archiveSystems a + h2 { margin-top: 32px; }
  #archiveSystems a {
    display: flex; justify-content: space-between; gap: 6px; align-items: center;
    padding: 10px 11px; margin-block: 3px; border-radius: 7px;
    text-decoration: none; font-weight: 520; color: var(--archive-label);
  }
  #archiveSystems time { font: 500 11px var(--mono); color: var(--archive-muted); }
  #archiveSystems a[aria-current=page] {
    background: var(--archive-selected); color: var(--archive-accent);
    box-shadow: inset 3px 0 var(--archive-accent); font-weight: 620;
  }
  #archiveSystems a[aria-current=page] time { color: inherit; }
  #archiveSelect {
    display: none; width: 100%; margin-bottom: 18px; border: 1px solid var(--archive-edge);
    border-radius: 7px; background: var(--archive-panel); padding: 10px; font-size: 16px; cursor: pointer;
  }
  .archive-layout article { min-width: 0; }
  #archiveTitle { font-size: clamp(27px,2.5vw,37px); font-weight: 620; letter-spacing: -.045em; line-height: 1.14; text-wrap: balance; }
  #archiveTitle:focus { outline: none; }
  .archive-intro { margin: 9px 0 23px; color: var(--archive-label); max-width: 72ch; font-size: 15px; }
  .archive-box {
    position: relative; background: #080f19; border: 1px solid var(--archive-edge);
    border-radius: 13px; box-shadow: 0 9px 25px #03070c22; overflow: hidden; height: clamp(490px,64vh,740px);
  }
  #archiveDisplay {
    position: absolute; inset: 0; overflow: auto; container-type: size; scrollbar-width: thin;
    background: #080f19; color: #f3f7fc;
  }
  .archive-message {
    position: absolute; inset: 0; background: #080f19; display: grid; place-content: center;
    justify-items: center; padding: 23px; color: #d8e9fa; text-align: center; overflow-wrap: anywhere;
  }
  .archive-note { display: flex; align-items: center; gap: 12px; margin: 16px 2px; color: var(--archive-muted); font-size: 13px; }
  .archive-note::before {
    content: 'i'; display: grid; place-items: center; flex: none; font: 600 11px var(--mono);
    border-radius: 50%; width: 17px; height: 17px; border: 1.4px solid currentColor;
  }
  #archiveInspect { min-width: 0; padding-top: 5px; }
  .archive-meter, .archive-files, .archive-controls, .archive-speed {
    display: grid; grid-template-columns: repeat(2,minmax(0,1fr)); gap: 8px;
  }
  .archive-meter div { display: flex; flex-direction: column; min-width: 0; gap: 8px; }
  .archive-meter b { font: 550 clamp(14px,1.25vw,18px)/1.25 var(--mono); letter-spacing: -.05em; overflow-wrap: anywhere; }
  #archiveInspect button, .archive-files a {
    background: var(--archive-panel); border: 1px solid var(--archive-edge);
    font-size: 13px; font-weight: 600; padding: 9px 4px; border-radius: 6px;
    min-height: 40px; color: var(--text);
  }
  .archive-speed { gap: 3px; padding: 3px; margin: 15px 0 4px; background: var(--archive-track); border-radius: 8px; }
  #archiveInspect .archive-speed button {
    border-color: transparent; background: transparent; min-height: 34px;
    padding: 7px 4px; color: var(--archive-muted);
  }
  #archiveInspect .archive-speed button[aria-pressed=true] {
    color: var(--archive-accent); background: var(--archive-selected); border-color: var(--archive-selected-edge);
  }
  .archive-rate {
    display: flex; align-items: baseline; justify-content: space-between; gap: 4px;
    font: 500 13px/1.45 var(--mono); padding-block: 8px 2px;
  }
  .archive-rate strong { font-weight: 600; color: var(--archive-accent); font-size: 18px; }
  .archive-target { font: 500 11px/1.45 var(--mono); color: var(--archive-muted); }
  .archive-controls { grid-template-columns: 1.1fr 1fr 1fr; margin: 21px 0 28px; }
  .archive-controls[aria-disabled=true] button:enabled, #archiveSystems[aria-disabled=true] a { cursor: progress; }
  .archive-signal-title, #archiveInspect summary { display: flex; align-items: center; justify-content: space-between; }
  .archive-signal-title { margin-bottom: 7px; }
  #archiveInspect #archiveFormat { font: 550 11px var(--mono); min-height: 30px; padding: 4px 8px; }
  .archive-signals { border-bottom: 1px solid var(--archive-divider); }
  .archive-signals details { border-top: 1px solid var(--archive-divider); }
  #archiveInspect summary { cursor: pointer; gap: 10px; padding-block: 14px; font-size: 13px; color: var(--archive-label); }
  #archiveInspect summary::-webkit-details-marker { display: none; }
  #archiveInspect summary:hover, #archiveInspect details[open] summary { color: var(--text); }
  #archiveInspect summary::before {
    content: ''; border: solid var(--archive-muted); border-width: 0 1.5px 1.5px 0;
    transform: rotate(-45deg); padding: 2.5px; margin-left: 2px;
  }
  #archiveInspect details[open] summary::before { transform: rotate(45deg); }
  .archive-signals summary span { flex: 1; }
  .archive-signals b { color: var(--archive-accent); text-align: right; font: 550 14px/1.25 var(--mono); }
  .archive-signals p { font-size: 13px; font-weight: 430; color: var(--archive-muted); margin: 0; padding: 0 5px 16px 0; }
  .archive-signals code { display: block; margin-top: 9px; font: 500 12px var(--mono); color: var(--warn); }
  .archive-files { grid-template-columns: auto 36%; margin: 24px 0 3px; }
  #archiveInspect .archive-credits summary { justify-content: start; }
  .archive-credits div { display: flex; flex-wrap: wrap; gap: 8px 15px; font-size: 13px; }
  .archive-credits a { display: inline-flex; gap: 3px; align-items: center; color: var(--archive-accent); }
  .archive-credits .ui-icon { width: 14px; }
  @media (min-width: 791px) {
    #archiveDisplay .hist-run { display: none; }
    #archiveDisplay .hist-toolbar details:only-child { margin-left: 0; }
  }
  @media (max-width: 1120px) {
    .archive-layout { grid-template-columns: minmax(0,1fr) 250px; gap: 22px; }
    #archiveSystems { display: none; }
    #archiveSelect { display: block; }
    .archive-head .archive-wrap { min-height: 62px; }
  }
  @media (max-width: 940px) { .archive-long { display: none; } }
  @media (max-width: 790px) {
    .archive-layout { display: block; padding-block: 21px; }
    .archive-intro { font-size: 14px; margin-bottom: 16px; }
    .archive-box { height: clamp(470px,64svh,640px); }
    #archiveInspect { padding: 19px 0 30px; border-top: 1px solid var(--archive-divider); }
    .archive-meter b { font-size: 19px; }
    .archive-controls { margin: 14px 0 21px; }
    .archive-note { margin-bottom: 24px; }
    .archive-actions { gap: 6px; }
    #archiveOpen { font-size: 12.5px; gap: 6px; padding: 10px; }
    #archiveBack span { display: none; }
    #archiveBack { padding-inline: 8px; min-height: 38px; }
  }
  @media (max-width: 560px) {
    .archive-wrap { padding-inline: 14px; }
    .archive-brand { gap: 7px; }
    .archive-brand b { display: none; }
    .archive-brand span { border: 0; margin: 0; padding: 0; font-size: 14px; line-height: 1.1; color: var(--text); max-width: 73px; }
    .archive-brand svg { width: 25px; }
    .archive-head .archive-wrap { min-height: 65px; }
    #archiveTitle { font-size: 26px; }
    .archive-box { height: clamp(456px,61svh,595px); }
  }
  @media (max-width: 370px) {
    .archive-wrap { padding-inline: 10px; }
    .archive-head .archive-wrap { gap: 6px; }
    #archiveOpen { font-size: 11px; padding-inline: 6px; }
    #archiveBack { padding: 6px; }
  }
`;
