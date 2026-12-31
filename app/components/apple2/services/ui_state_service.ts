import { setDomProperty } from '../../../core/lib/dom_updates';

function requireFn(name: string, fn: unknown) {
  if (typeof fn !== 'function') {
    throw new Error(`createApple2UiStateService requires function: ${name}`);
  }
}

export function createApple2UiStateService({
  dom,
  state,
  runtime,
  parsePcLiteral,
  hexWord,
  refreshApple2Screen,
  refreshApple2Debug,
  refreshMemoryView,
  refreshWatchTable,
  refreshStatus
}: Unsafe = {}) {
  if (!dom || !state || !runtime) {
    throw new Error('createApple2UiStateService requires dom/state/runtime');
  }
  requireFn('parsePcLiteral', parsePcLiteral);
  requireFn('hexWord', hexWord);
  requireFn('refreshApple2Screen', refreshApple2Screen);
  requireFn('refreshApple2Debug', refreshApple2Debug);
  requireFn('refreshMemoryView', refreshMemoryView);
  requireFn('refreshWatchTable', refreshWatchTable);
  requireFn('refreshStatus', refreshStatus);

  // Restore only controls we disabled when switching between boards.
  // The W1 display must show the same inputs that the two cores read.
  const dumpControls = [
    dom.memoryDumpFile, dom.memoryDumpAssetPath, dom.memoryDumpOffset, dom.memoryDumpLoadBtn,
    dom.memoryDumpSaveBtn, dom.memorySnapshotSaveBtn, dom.memoryDumpLoadLastBtn,
    dom.loadKaratekaBtn, dom.memoryResetVector, dom.memoryResetBtn
  ].filter(Boolean);
  const writeControls = [dom.memoryWriteAddr, dom.memoryWriteValue, dom.memoryWriteBtn].filter(Boolean);
  let disabledControls: Array<{ disabled: boolean }> = [];
  let activeNotice = '';
  const sparcNotice = 'SPARC64 memory is read-only. Reset the system to run both cores again.';
  const ao486Notice = 'AO486 memory is read-only. RAM may differ from data still in the hardware cache.';
  const gameBoyNotice = 'Game Boy supports memory inspection and RAM writes. Use the System tab to open a cartridge or restart.';

  function isApple2UiEnabled() {
    return state.apple2.enabled && !!runtime.sim;
  }

  function updateIoToggleUi() {
    const active = isApple2UiEnabled();
    const ioConfig = state.apple2?.ioConfig || {};
    const displayMode = String(ioConfig.display?.mode || '');
    const supportsHires = displayMode
      ? displayMode === 'apple2'
      : runtime.sim?.runner_kind?.() === 'apple2';
    const supportsColor = supportsHires;
    const supportsSound = ioConfig.sound ? ioConfig.sound.enabled !== false : true;
    const hires = supportsHires && !!state.apple2.displayHires;
    const canvas = active && (hires || displayMode === 'vga_text');
    setDomProperty(dom.toggleHires, 'checked', hires);
    setDomProperty(dom.toggleHires, 'disabled', !active || !supportsHires);
    setDomProperty(dom.toggleColor, 'checked', !!state.apple2.displayColor && supportsColor);
    setDomProperty(dom.toggleColor, 'disabled', !active || !supportsColor || !state.apple2.displayHires);
    setDomProperty(dom.toggleSound, 'checked', !!state.apple2.soundEnabled);
    setDomProperty(dom.toggleSound, 'disabled', !active || !supportsSound);
    setDomProperty(dom.apple2TextScreen, 'hidden', canvas ||
      (active && (displayMode === 'gameboy' || displayMode === 'sparc64' || displayMode === 'processor')));
    setDomProperty(dom.apple2HiresCanvas, 'hidden', !canvas);
    const notice = ioConfig.api === 'gameboy' ? gameBoyNotice
      : ioConfig.api === 'processor' ? 'Read-only experiment. Reset to run the selected program again.'
      : ioConfig.api === 'sparc64' ? sparcNotice : ioConfig.api === 'ao486_system' ? ao486Notice : '';
    if (notice !== activeNotice) {
      for (const control of disabledControls) control.disabled = false;
      const controls = !notice ? [] : notice === gameBoyNotice ? dumpControls : [...dumpControls, ...writeControls];
      disabledControls = controls.filter(control => !control.disabled);
      for (const control of disabledControls) control.disabled = true;
      if (dom.memoryDumpAssetTree) dom.memoryDumpAssetTree.inert = !!notice;
      if (dom.memoryDumpStatus?.textContent === activeNotice) setMemoryDumpStatus(notice);
      activeNotice = notice;
    }
    if (notice && dom.memoryDumpStatus?.textContent !== notice) setMemoryDumpStatus(notice);
  }

  function setMemoryDumpStatus(message: unknown) {
    if (dom.memoryDumpStatus) {
      dom.memoryDumpStatus.textContent = message || '';
    }
  }

  function setMemoryResetVectorInput(value: unknown) {
    if (!dom.memoryResetVector) {
      return;
    }
    const parsed = parsePcLiteral(value);
    dom.memoryResetVector.value = parsed == null ? '' : `0x${hexWord(parsed)}`;
  }

  function refreshApple2UiState() {
    refreshApple2Screen();
    refreshApple2Debug();
    refreshMemoryView();
    refreshWatchTable();
    refreshStatus();
  }

  function formatHex16(value: unknown) {
    return hexWord(value);
  }

  return {
    isApple2UiEnabled,
    updateIoToggleUi,
    setMemoryDumpStatus,
    setMemoryResetVectorInput,
    refreshApple2UiState,
    formatHex16
  };
}
