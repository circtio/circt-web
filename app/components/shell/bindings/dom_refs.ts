export function createShellDomRefs(documentRef = globalThis.document) {
  const terminalOutput = documentRef.getElementById('terminalOutput');
  return {
    appShell: documentRef.getElementById('appShell'),
    viewer: documentRef.querySelector<HTMLElement>('.viewer'),
    controlsPanel: documentRef.getElementById('controlsPanel'),
    closeSettingsBtn: documentRef.getElementById('closeSettingsBtn'),
    settingsBackdrop: documentRef.getElementById('settingsBackdrop'),
    traceSettingsBtn: documentRef.getElementById('traceSettingsBtn'),
    viewWaveformsBtn: documentRef.getElementById('viewWaveformsBtn'),
    sidebarToggleBtn: documentRef.getElementById('sidebarToggleBtn'),
    terminalToggleBtn: documentRef.getElementById('terminalToggleBtn'),
    terminalPanel: documentRef.getElementById('terminalPanel'),
    terminalResizeHandle: documentRef.getElementById('terminalResizeHandle'),
    terminalOutput,
    terminalInput: terminalOutput,
    terminalRunBtn: null,
    themeSelect: documentRef.getElementById('themeSelect'),
    tabButtons: Array.from(documentRef.querySelectorAll<HTMLElement>('.tab-btn')),
    tabPanels: Array.from(documentRef.querySelectorAll<HTMLElement>('.tab-panel'))
  };
}
