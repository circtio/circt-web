export const WORKSPACE_STYLE = String.raw`
  .app-shell {
    --sidebar-width: 264px;
    --header-height: 64px;
    --space: clamp(12px, 1.25vw, 20px);
    --soft-text: var(--text);
    --on-accent: #fff;
    --accent-line: var(--border);
    display: grid;
    grid-template-columns: var(--sidebar-width) minmax(0, 1fr);
    grid-template-rows: auto minmax(0, 1fr);
    height: 100vh;
    height: 100dvh;
    overflow: hidden;
    background: var(--bg-0);
  }
  .theme-shenzhen .app-shell {
    --bg-0: #0b121c;
    --bg-1: #0e1824;
    --bg-2: #182536;
    --line: #273547;
    --border: #37495d;
    --muted: #9eb3ca;
    --soft-text: #cfdded;
    --accent: #72e7c6;
    --on-accent: #082420;
    --accent-bg: #153632;
    --accent-line: #275850;
    --hover: #22364b;
    --focus: #8bf0d2;
  }
  #appShell[hidden], #settingsBackdrop, .controls-collapsed .workspace-sidebar,
  .app-shell:not(.controls-collapsed) #sidebarToggleBtn,
  .presenting :is(.workspace-sidebar,#settingsBackdrop,#sidebarToggleBtn,#terminalToggleBtn,#settingsToggleBtn) {
    display: none;
  }
  .app-shell.controls-collapsed { grid-template-columns: minmax(0, 1fr); }
  .app-shell > .viewer { grid-area: 2 / -2; }
  .workspace-header {
    grid-area: 1 / -2;
    display: flex;
    align-items: center;
    min-width: 0;
    min-height: var(--header-height);
    gap: 14px;
    padding: 8px var(--space);
    border-bottom: 1px solid var(--line);
    background: var(--bg-1);
  }
  .workspace-header .simulator-title, #projectNotice.summary {
    position: absolute;
    width: 1px;
    height: 1px;
    clip-path: inset(50%);
    overflow: hidden;
    white-space: nowrap;
  }
  .workspace-header button, .transport, .current-project,
  .workspace-brand a, .project-search, .projects-heading, .settings-heading,
  .workspace-sidebar .sidebar-link:not([hidden]), #openHardwareArchiveBtn, #projectList button {
    display: flex;
    align-items: center;
    gap: 8px;
  }
  .workspace-header button {
    min-height: 36px;
    justify-content: center;
    padding-inline: 10px;
    border-radius: 7px;
  }
  .workspace-header .toolbar-icon-btn, .sidebar-link, #closeProjectsBtn, #closeSettingsBtn, #clearProjectSearch {
    background: transparent;
    color: var(--muted);
    border-color: transparent;
  }
  .toolbar-icon-btn .ui-icon { width: 18px; height: 18px; }
  .workspace-header .toolbar-icon-btn.is-active, #openHardwareArchiveBtn {
    color: var(--accent);
    background: var(--accent-bg);
    border-color: var(--accent-line);
  }
  .current-project { flex: 1 1 auto; min-width: 0; max-width: 280px; gap: 4px; }
  .workspace-header #sidebarToggleBtn { flex: none; width: 36px; padding: 0; }
  #currentProjectBtn {
    font-size: 16px;
    font-weight: 620;
    letter-spacing: -.02em;
    color: var(--text);
    padding-inline: 5px;
    justify-content: flex-start;
  }
  #currentProjectBtn .ui-icon { color: var(--accent); }
  #currentProjectName { overflow: hidden; text-overflow: ellipsis; }
  #currentProjectBtn:disabled #currentProjectName { display: none; }
  #currentProjectBtn:disabled::after { content: 'Loading…'; }
  .transport { flex: none; gap: 6px; }
  .transport button { gap: 5px; color: var(--soft-text); }
  .transport .ui-icon { width: 15px; height: 15px; }
  .workspace-header:not(:has([data-state="Running"])) #runBtn,
  .workspace-header:has([data-state="Running"]) #pauseBtn {
    background: var(--accent);
    color: var(--on-accent);
    border-color: transparent;
  }
  .transport button:hover:not(:disabled) { filter: brightness(1.12); }
  #runSpeed { flex: none; width: 86px; min-height: 36px; padding-inline: 7px; }
  .execution {
    display: grid;
    grid-template-columns: auto auto;
    align-items: center;
    justify-content: end;
    gap: 0 8px;
    margin-left: auto;
    font: 470 11.5px/1.5 var(--mono);
    text-align: right;
    white-space: nowrap;
    color: var(--muted);
  }
  #executionState {
    grid-area: 1 / 1;
    display: flex;
    align-items: center;
    justify-content: end;
    gap: 6px;
    font: 570 12px/1.5 var(--ui);
    color: var(--text);
  }
  #executionState::before {
    content: '';
    width: 6px;
    height: 6px;
    border-radius: 50%;
    background: var(--warn);
  }
  #executionState[data-state="Running"] { color: var(--accent); }
  #executionState[data-state="Running"]::before { background: currentColor; }
  #executionState[data-state="Error"]::before { background: var(--danger); }
  #achievedSpeed { color: var(--text); }
  #achievedSpeed:empty { display: none; }
  .cycle-label { grid-column: 1 / -1; }
  #terminalToggleBtn { position: relative; margin-left: 10px; }
  #terminalToggleBtn::before {
    content: '';
    width: 1px;
    height: 25px;
    position: absolute;
    left: -11px;
    background: var(--line);
  }
  #settingsToggleBtn { margin-left: -11px; }

  .workspace-sidebar {
    grid-area: 1 / 1 / -1;
    display: flex;
    flex-direction: column;
    min-height: 0;
    min-width: 0;
    border-right: 1px solid var(--line);
    background: var(--bg-1);
  }
  .workspace-brand {
    display: flex;
    align-items: center;
    flex: none;
    height: var(--header-height);
    padding-left: 21px;
    border-bottom: 1px solid var(--line);
    font-size: 20px;
    font-weight: 710;
    letter-spacing: -.05em;
    gap: 13px;
  }
  .workspace-brand a { text-decoration: none; color: inherit; }
  .workspace-brand svg { color: var(--accent); width: 27px; height: 27px; }
  .workspace-brand span {
    border-left: 1px solid var(--border);
    padding-left: 13px;
    font-size: 16px;
    font-weight: 480;
    letter-spacing: -.02em;
    color: var(--muted);
  }
  #projectsPanel:not([hidden]) { display: flex; flex-direction: column; flex: 1; min-height: 0; }
  .settings-heading, .projects-heading { justify-content: space-between; padding: 17px 13px 12px 18px; }
  .settings-heading h2, .projects-heading h2 { font-size: 19px; letter-spacing: -.015em; font-weight: 620; }
  #clearProjectSearch:not([hidden]), #closeProjectsBtn, #closeSettingsBtn {
    display: grid;
    place-items: center;
    padding: 0;
    width: 32px;
    flex: none;
  }
  #clearProjectSearch { margin-right: -5px; }
  #closeProjectsBtn .ui-icon, #closeSettingsBtn .ui-icon { width: 18px; height: 18px; }
  .project-search {
    margin: 0 16px;
    flex: none;
    height: 39px;
    padding: 0 9px 0 11px;
    border: 1px solid var(--border);
    border-radius: 8px;
    color: var(--muted);
    background: var(--bg-0);
  }
  .project-search:focus-within { border-color: var(--accent); box-shadow: 0 0 0 3px var(--accent-bg); }
  #projectSearch {
    flex: 1;
    padding: 0;
    border: none;
    outline: none;
    background: transparent;
    font: 480 13.5px var(--ui);
  }
  .workspace-sidebar kbd {
    font: 500 10.5px var(--mono);
    letter-spacing: -.04em;
    border: 1px solid var(--line);
    border-radius: 4px;
    padding: 2px 5px;
  }
  #openHardwareArchiveBtn {
    margin: 11px 16px 4px;
    padding: 11px 12px;
    flex: none;
    font-size: 13.5px;
    gap: 10px;
    border-radius: 7px;
  }
  #openHardwareArchiveBtn .ui-icon:last-child, .sidebar-link kbd { margin-left: auto; }
  #openHardwareArchiveBtn:hover:enabled { border-color: var(--accent); background: var(--accent-bg); filter: brightness(1.13); }
  #projectList, #controlsPanel {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    overscroll-behavior: contain;
    scrollbar-width: thin;
    scrollbar-color: var(--border) transparent;
  }
  #projectList { padding: 0 13px 19px; }
  #projectList[aria-busy=true] { opacity: .6; }
  #projectList h3 {
    display: flex;
    justify-content: space-between;
    margin: 24px 9px 10px;
    padding-top: 2px;
    text-transform: uppercase;
    color: var(--muted);
    font-size: 10.5px;
    letter-spacing: .09em;
  }
  #projectList h3 span { font-weight: 500; letter-spacing: 0; }
  #projectList button {
    width: 100%;
    min-height: 38px;
    margin: 1px 0;
    gap: 11px;
    padding: 7px 10px;
    color: var(--soft-text);
    background: transparent;
    border-color: transparent;
    border-radius: 7px;
    text-align: left;
    font: 500 13.5px/1.3 var(--ui);
    white-space: normal;
    letter-spacing: -.006em;
  }
  #projectList button .ui-icon { color: var(--muted); }
  #projectList button[aria-current=page] {
    color: var(--accent);
    background: var(--accent-bg);
    font-weight: 610;
    box-shadow: inset 2.5px 0 var(--accent);
  }
  #projectList button[aria-current=page] .ui-icon { color: inherit; }
  #projectList button[aria-current=page]::after {
    content: '';
    height: 6px;
    width: 6px;
    border-radius: 50%;
    background: var(--accent);
    margin-left: auto;
    flex: none;
  }
  #projectList button:hover, #projectList button.candidate { background: var(--hover); color: var(--text); }
  #projectList button.candidate { border-color: var(--border); }
  #projectList button.candidate::after { content: '↵'; color: var(--muted); margin-left: auto; width: auto; height: auto; background: none; }
  #projectList small { display: block; color: var(--muted); font: 480 11px/1.6 var(--ui); margin-top: 2px; }
  #projectList mark { background: transparent; color: var(--accent); font-weight: 670; }
  #projectNotice:not(.summary) { color: var(--muted); margin: 0; padding: 10px 23px; font-size: 13px; }
  .workspace-sidebar .sidebar-link {
    flex: none;
    padding: 17px 23px;
    border: none;
    border-top: 1px solid var(--line);
    border-radius: 0;
    font-size: 13.5px;
    margin-top: auto;
    outline-offset: -4px;
  }
  .settings-heading {
    position: sticky;
    top: 0;
    z-index: 2;
    border-bottom: 1px solid var(--line);
    background: var(--bg-1);
  }
  #loadRunnerBtn { width: 100%; margin-bottom: 5px; }

  @media (max-width: 1340px) {
    .app-shell { --sidebar-width: 250px; }
    .workspace-header { gap: 11px; }
    .workspace-header button { padding-inline: 8px; }
    #terminalToggleBtn span, #settingsToggleBtn span { display: none; }
    #terminalToggleBtn, #settingsToggleBtn { width: 36px; flex: none; padding: 0; }
    #settingsToggleBtn { margin-left: -8px; }
  }
  @media (max-width: 1100px) {
    .app-shell { grid-template-columns: minmax(0, 1fr); }
    .workspace-sidebar {
      position: fixed;
      inset: 0 auto 0 0;
      z-index: 14;
      width: min(304px, 88vw);
      box-shadow: 12px 12px 32px #02081330;
    }
    .app-shell:not(.controls-collapsed):not(.presenting) #settingsBackdrop {
      display: block;
      position: fixed;
      inset: 0;
      z-index: 13;
      background: #010813af;
    }
  }
  @media (max-width: 1100px), (pointer: coarse) {
    .workspace-sidebar kbd { display: none; }
    .workspace-header :is(#sidebarToggleBtn, #settingsToggleBtn, #terminalToggleBtn),
    #closeSettingsBtn, #closeProjectsBtn { min-width: 44px; min-height: 44px; }
    .settings-heading, .projects-heading { padding-block: 8px; }
    #projectSearch { font-size: 16px; }
    .project-search, #projectList button, #openHardwareArchiveBtn { min-height: 44px; }
    .controls button, .controls input, .controls select { min-height: 36px; }
  }
  @media (max-width: 920px), (min-width: 1101px) and (max-width: 1200px) {
    .workspace-header { gap: 8px; padding-inline: 10px; }
    .workspace-header .transport .ui-icon { display: none; }
    #settingsToggleBtn { margin-left: -5px; }
    #currentProjectBtn { font-size: 14px; }
    .execution { font-size: 10.5px; }
  }
  @media (max-width: 760px) {
    .app-shell { --header-height: 58px; --space: 10px; }
    .workspace-header {
      display: grid;
      grid-template-columns: minmax(0,1fr) auto auto auto;
      grid-template-areas: 'project status terminal settings' 'buttons buttons buttons buttons';
      --speed-width: 84px;
      gap: 3px;
      padding: 3px 9px 10px;
    }
    .current-project { grid-area: project; gap: 0; margin-left: -6px; }
    .execution { grid-area: status; gap: 0 5px; font-size: 10px; }
    #executionState { font-size: 11px; gap: 4px; }
    #terminalToggleBtn { grid-area: terminal; margin: 0; }
    #terminalToggleBtn::before { display: none; }
    #settingsToggleBtn { grid-area: settings; margin: 0 -6px 0 -3px; }
    .workspace-header .transport { grid-area: buttons; gap: 5px; margin-right: calc(var(--speed-width) + 5px); }
    .workspace-header .transport button { flex: 1; padding-inline: 4px; font-size: 12px; }
    #runSpeed { grid-area: 2 / 3 / 3 / -1; justify-self: end; width: var(--speed-width); font-size: 12px; }
    #currentProjectBtn .ui-icon { display: none; }
  }
  @media (max-width: 370px) {
    .workspace-header { --speed-width: 80px; }
    #executionState { font-size: 0; gap: 0; }
    #runSpeed { padding-inline: 4px; }
  }
  @media (max-height: 490px) {
    .workspace-brand { display: none; }
    .workspace-sidebar .sidebar-link { padding-block: 12px; }
    #projectList h3 { margin-block: 12px 4px; }
  }
`;
