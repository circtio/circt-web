// @ts-nocheck
import { COMPACT_WORKSPACE, SIDEBAR_COLLAPSED_KEY } from '../config/constants';
import { supportsRunnerBackend } from '../../sim/runtime/backend_defs';
import { setRunnerBusy } from '../services/runner_availability';
import { createListenerGroup } from '../../../core/bindings/listener_group';

const TERMINAL_MIN_HEIGHT_PX = 260;
const TERMINAL_VIEWPORT_MARGIN_PX = 140;

function isTerminalTextEntryKey(event: unknown) {
  if (!event || typeof event.key !== 'string') {
    return false;
  }
  if (event.ctrlKey || event.metaKey || event.altKey) {
    return false;
  }
  return event.key.length === 1;
}

function terminalUartPassthroughEnabled(state: unknown) {
  return !!state?.terminal?.uartPassthrough;
}

function queueTerminalUartText(text: unknown, apple2: unknown) {
  if (!text || typeof apple2?.queueKey !== 'function') {
    return false;
  }

  const normalized = String(text || '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  if (!normalized) {
    return false;
  }

  for (const char of normalized) {
    if (char === '\n') {
      apple2.queueKey('\r');
    } else {
      apple2.queueKey(char);
    }
  }
  return true;
}

export function bindCoreBindings({
  dom,
  state,
  runtime,
  shell,
  runner,
  sim,
  apple2,
  store,
  util,
  log
}: unknown) {
  const listeners = createListenerGroup();
  const globalWindow = globalThis.window;
  const globalDocument = globalThis.document;
  const resizeState = {
    active: false,
    startY: 0,
    startHeight: 0
  };
  let runnerLoadInProgress = false;
  let backendSelectedByUser = false;

  function setRunnerLoading(loading: boolean) {
    runnerLoadInProgress = loading;
    setRunnerBusy(dom, loading);
    if (dom.loadRunnerBtn) dom.loadRunnerBtn.textContent = loading ? 'Loading…' : 'Load';
    // Both selectors describe the worker being started. A second
    // selection during startup would change the UI without reloading it.
    for (const control of [dom.runnerSelect, dom.backendSelect, dom.loadRunnerBtn]) {
      if (control) control.disabled = loading;
    }
  }

  async function yieldToUi() {
    if (globalWindow && typeof globalWindow.requestAnimationFrame === 'function') {
      await new Promise<void>((resolve) => {
        globalWindow.requestAnimationFrame(() => resolve());
      });
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, 0));
  }

  function terminalMaxHeightPx() {
    const viewportHeight = Number(globalWindow?.innerHeight || 0);
    if (!Number.isFinite(viewportHeight) || viewportHeight <= 0) {
      return TERMINAL_MIN_HEIGHT_PX;
    }
    return Math.max(
      TERMINAL_MIN_HEIGHT_PX,
      viewportHeight - TERMINAL_VIEWPORT_MARGIN_PX
    );
  }

  function clampTerminalHeight(px: unknown) {
    const maxPx = terminalMaxHeightPx();
    return Math.max(TERMINAL_MIN_HEIGHT_PX, Math.min(maxPx, Math.round(px)));
  }

  function stopTerminalResize() {
    if (!resizeState.active) {
      return;
    }
    resizeState.active = false;
    globalDocument?.body?.classList?.remove('terminal-resizing');
    if (globalWindow && typeof globalWindow.dispatchEvent === 'function') {
      const ResizeEventCtor = globalWindow.Event || globalThis.Event;
      if (typeof ResizeEventCtor === 'function') {
        globalWindow.dispatchEvent(new ResizeEventCtor('resize'));
      }
    }
  }

  listeners.on(dom.loadRunnerBtn, 'click', async () => {
    if (runnerLoadInProgress) {
      return;
    }
    setRunnerLoading(true);
    if (dom.runnerStatus) {
      dom.runnerStatus.textContent = 'Loading...';
    }
    try {
      await yieldToUi();
      await runner.loadPreset({
        showLoadingUi: true,
        applyPresetPreferredBackend: false
      });
    } finally {
      setRunnerLoading(false);
    }
  });

  const compact = globalWindow?.matchMedia?.(COMPACT_WORKSPACE);
  function closeSettings() {
    shell.setSidebarCollapsed(true);
    dom.sidebarToggleBtn?.focus();
  }
  listeners.on(compact, 'change', () => {
    let collapsed = compact.matches;
    if (!collapsed) {
      try {
        collapsed = globalWindow.localStorage.getItem(SIDEBAR_COLLAPSED_KEY) !== '0';
      } catch { collapsed = true; }
    }
    shell.setSidebarCollapsed(collapsed);
  });
  listeners.on(dom.sidebarToggleBtn, 'click', () => {
    shell.setSidebarCollapsed(!state.sidebarCollapsed);
    if (compact?.matches && !state.sidebarCollapsed) dom.closeSettingsBtn?.focus();
  });
  listeners.on(dom.closeSettingsBtn, 'click', closeSettings);
  listeners.on(dom.settingsBackdrop, 'click', closeSettings);
  listeners.on(globalDocument, 'keydown', (event: KeyboardEvent) => {
    if (event.key === 'Escape' && compact?.matches && !state.sidebarCollapsed) closeSettings();
  });
  listeners.on(dom.traceSettingsBtn, 'click', () => {
    shell.setSidebarCollapsed(false);
    const panel = dom.traceStartBtn.closest('.trace-settings');
    if (panel?.classList.contains('is-collapsed')) panel.querySelector('.panel-collapse-btn')?.click();
    panel?.scrollIntoView({ block: 'nearest' });
    dom.traceStartBtn.focus();
  });
  listeners.on(dom.viewWaveformsBtn, 'click', () => {
    if (compact?.matches) shell.setSidebarCollapsed(true);
    shell.setActiveTab('vcdTab');
    dom.traceSettingsBtn?.focus();
  });

  listeners.on(dom.terminalToggleBtn, 'click', () => {
    if (compact?.matches && !state.sidebarCollapsed) shell.setSidebarCollapsed(true);
    shell.setTerminalOpen(!state.terminalOpen, { focus: true });
  });

  listeners.on(dom.terminalResizeHandle, 'mousedown', (event: unknown) => {
    if (!dom.terminalPanel || event.button !== 0) {
      return;
    }
    const rect = dom.terminalPanel.getBoundingClientRect();
    resizeState.active = true;
    resizeState.startY = event.clientY;
    resizeState.startHeight = rect.height;
    globalDocument?.body?.classList?.add('terminal-resizing');
    event.preventDefault();
  });

  listeners.on(globalWindow, 'mousemove', (event: unknown) => {
    if (!resizeState.active || !dom.terminalPanel) {
      return;
    }
    const delta = resizeState.startY - event.clientY;
    const nextHeight = clampTerminalHeight(resizeState.startHeight + delta);
    dom.terminalPanel.style.height = `${nextHeight}px`;
    dom.terminalPanel.style.maxHeight = `${terminalMaxHeightPx()}px`;
  });

  listeners.on(globalWindow, 'mouseup', () => {
    stopTerminalResize();
  });

  listeners.on(globalWindow, 'blur', () => {
    stopTerminalResize();
  });

  listeners.on(globalWindow, 'resize', () => {
    if (!dom.terminalPanel?.style?.height) {
      return;
    }
    const currentHeight = Number.parseFloat(dom.terminalPanel.style.height);
    if (!Number.isFinite(currentHeight)) {
      return;
    }
    dom.terminalPanel.style.height = `${clampTerminalHeight(currentHeight)}px`;
    dom.terminalPanel.style.maxHeight = `${terminalMaxHeightPx()}px`;
  });

  listeners.on(dom.terminalOutput, 'keydown', async (event: unknown) => {
    if (terminalUartPassthroughEnabled(state) && typeof apple2?.queueKey === 'function') {
      if (event.ctrlKey && !event.metaKey && !event.altKey && String(event.key || '').toLowerCase() === 'u') {
        state.terminal.uartPassthrough = false;
        sim.refreshStatus();
        event.preventDefault();
        return;
      }

      if (event.key === 'Enter') {
        event.preventDefault();
        apple2.queueKey('\r');
        return;
      }
      if (event.key === 'Backspace') {
        event.preventDefault();
        apple2.queueKey(String.fromCharCode(0x08));
        return;
      }
      if (event.key === 'Tab') {
        event.preventDefault();
        apple2.queueKey('\t');
        return;
      }
      if (isTerminalTextEntryKey(event)) {
        event.preventDefault();
        apple2.queueKey(event.key);
        return;
      }
    }

    if (event.key === 'Enter') {
      event.preventDefault();
      await shell.submitTerminalInput();
      return;
    }
    if (event.key === 'ArrowUp') {
      event.preventDefault();
      shell.terminalHistoryNavigate(-1);
      return;
    }
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      shell.terminalHistoryNavigate(1);
      return;
    }
    if (event.key === 'Backspace') {
      event.preventDefault();
      shell.terminalBackspaceInput();
      return;
    }
    if (
      event.key === 'ArrowLeft'
      || event.key === 'ArrowRight'
      || event.key === 'Home'
      || event.key === 'End'
      || event.key === 'PageUp'
      || event.key === 'PageDown'
    ) {
      event.preventDefault();
      shell.terminalFocusInput();
      return;
    }
    if (isTerminalTextEntryKey(event)) {
      event.preventDefault();
      shell.terminalAppendInput(event.key);
    }
  });

  listeners.on(dom.terminalOutput, 'paste', (event: unknown) => {
    const pasted = String(event.clipboardData?.getData('text') || '');
    if (!pasted) {
      return;
    }
    if (terminalUartPassthroughEnabled(state) && queueTerminalUartText(pasted, apple2)) {
      event.preventDefault();
      return;
    }
    event.preventDefault();
    shell.terminalAppendInput(pasted);
  });

  listeners.on(dom.terminalOutput, 'focus', () => {
    shell.terminalFocusInput();
  });

  listeners.on(dom.terminalOutput, 'mousedown', () => {
    setTimeout(() => {
      shell.terminalFocusInput();
    }, 0);
  });

  listeners.on(dom.themeSelect, 'change', () => {
    shell.applyTheme(dom.themeSelect.value);
  });

  listeners.on(dom.backendSelect, 'change', async () => {
    if (runnerLoadInProgress) return;
    backendSelectedByUser = true;
    const next = util.getBackendDef(dom.backendSelect.value).id;
    if (state.backend === next && runtime?.instance) {
      sim.refreshStatus();
      return;
    }
    store.setBackendState(next);
    setRunnerLoading(true);
    try {
      await runner.ensureBackendInstance(next);
      dom.simStatus.textContent = `WASM ready (${next})`;
      if (String(dom.irJson?.value || '').trim()) {
        const preset = runner.currentPreset();
        await runner.loadPreset({
          presetOverride: preset,
          logLoad: false,
          setPreferredTab: false,
          showLoadingUi: false,
          applyPresetPreferredBackend: false
        });
      } else {
        sim.refreshStatus();
      }
      log(`Switched backend to ${next}`);
    } catch (err: unknown) {
      dom.simStatus.textContent = `Backend ${next} unavailable: ${err.message || err}`;
      log(`Backend load failed (${next}): ${err.message || err}`);
      if (dom.backendStatus) {
        dom.backendStatus.textContent = `Backend: ${next} (unavailable)`;
      }
    } finally {
      setRunnerLoading(false);
    }
  });

  listeners.on(dom.runnerSelect, 'change', () => {
    if (runnerLoadInProgress) return;
    const preset = runner.getPreset(dom.runnerSelect.value);
    store.setRunnerPresetState(preset.id);
    const preferred = preset.preferredBackend;
    const options = dom.backendSelect?.options;
    if (options) {
      for (const option of options) option.disabled = !supportsRunnerBackend(preset, option.value);
      if (!supportsRunnerBackend(preset, dom.backendSelect.value)) backendSelectedByUser = false;
    }
    if (!backendSelectedByUser && preferred && dom.backendSelect) {
      dom.backendSelect.value = preferred;
      if (dom.backendSelect.value === preferred) {
        store.setBackendState(preferred);
      }
    }
    runner.updateIrSourceVisibility();
    sim.refreshStatus();
  });

  listeners.on(dom.loadSampleBtn, 'click', () => {
    if (!runner.currentPreset().usesManualIr) {
      return;
    }
    runner.loadSample();
  });

  listeners.on(dom.sampleSelect, 'change', () => {
    if (!runner.currentPreset().usesManualIr) {
      return;
    }
    runner.loadSample();
  });

  const tabButtons = Array.isArray(dom.tabButtons) ? dom.tabButtons : [];
  for (const [index, btn] of tabButtons.entries()) {
    listeners.on(btn, 'keydown', (event: KeyboardEvent) => {
      if (event.altKey || event.ctrlKey || event.metaKey) return;
      const count = tabButtons.length;
      const target = {
        ArrowRight: (index + 1) % count, ArrowLeft: (index + count - 1) % count,
        Home: 0, End: count - 1
      }[event.key];
      if (target == null) return;
      event.preventDefault();
      tabButtons[target].focus();
      shell.setActiveTab(tabButtons[target].dataset.tab);
    });
    listeners.on(btn, 'click', () => {
      const tabId = btn.dataset.tab;
      if (!tabId) {
        return;
      }
      shell.setActiveTab(tabId);
    });
  }

  // The page can be visible while the initial worker is still loading.
  // Accept navigation and runner changes only once we can handle them.
  setRunnerLoading(false);
  for (const button of [dom.sidebarToggleBtn, dom.terminalToggleBtn, ...tabButtons]) {
    if (button) button.disabled = false;
  }

  return () => {
    stopTerminalResize();
    listeners.dispose();
  };
}
