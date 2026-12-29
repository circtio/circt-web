import { createListenerGroup } from '../../../core/bindings/listener_group';

interface IoBindingDeps {
  dom: Unsafe;
  state: Unsafe;
  apple2: Unsafe;
  sim: Unsafe;
  store: Unsafe;
  scheduleReduxUxSync: (reason: string) => void;
}

export function bindIoBindings({
  dom,
  state,
  apple2,
  sim,
  store,
  scheduleReduxUxSync
}: IoBindingDeps) {
  const listeners = createListenerGroup();

  listeners.on(dom.toggleHires, 'change', () => {
    store.setApple2DisplayHiresState(!!dom.toggleHires.checked);
    if (!state.apple2.displayHires) {
      store.setApple2DisplayColorState(false);
    }
    apple2.updateIoToggleUi();
    apple2.refreshScreen();
    scheduleReduxUxSync('toggleHires');
  });

  listeners.on(dom.toggleColor, 'change', () => {
    store.setApple2DisplayColorState(!!dom.toggleColor.checked);
    if (state.apple2.displayColor) {
      store.setApple2DisplayHiresState(true);
    }
    apple2.updateIoToggleUi();
    apple2.refreshScreen();
    scheduleReduxUxSync('toggleColor');
  });

  listeners.on(dom.toggleSound, 'change', async () => {
    await apple2.setSoundEnabled(!!dom.toggleSound.checked);
    if (!state.apple2.soundEnabled) {
      apple2.updateSpeakerAudio(0, 0);
    }
    sim.refreshStatus();
  });

  listeners.on(dom.clockSignal, 'change', () => {
    sim.refreshStatus();
  });

  function sendInput(enter: boolean) {
    const raw = dom.apple2KeyInput?.value || '';
    if (state.apple2.ioConfig?.keyboard?.mode === 'uart') {
      // Touch keyboards need an editable field to compose a shell command.
      // The worker batches the characters sent in the same task.
      for (const key of raw) apple2.queueKey(key);
      apple2.queueKey('\r');
    } else if (raw || enter) {
      apple2.queueKey(raw ? raw[0] : '\r');
    }
    dom.apple2KeyInput.value = '';
  }

  listeners.on(dom.apple2SendKeyBtn, 'click', () => sendInput(false));
  listeners.on(dom.apple2KeyInput, 'keydown', (event) => {
    const keyEvent = event as KeyboardEvent;
    if (keyEvent.key === 'Enter' && !keyEvent.isComposing) {
      keyEvent.preventDefault();
      sendInput(true);
    }
  });

  listeners.on(dom.apple2ClearKeysBtn, 'click', () => {
    dom.apple2KeyInput.value = '';
    state.apple2.keyQueue = [];
    sim.refreshStatus();
  });

  function typeOnDisplay(event: Event) {
    const keyEvent = event as KeyboardEvent;
    if (!apple2.isUiEnabled() || keyEvent.defaultPrevented || keyEvent.altKey || keyEvent.metaKey || keyEvent.ctrlKey) {
      return;
    }
    if (keyEvent.key.length === 1) {
      apple2.queueKey(keyEvent.key);
      keyEvent.preventDefault();
      return;
    }
    if (keyEvent.key === 'Enter') {
      apple2.queueKey('\r');
      keyEvent.preventDefault();
    } else if (keyEvent.key === 'Backspace') {
      apple2.queueKey(String.fromCharCode(0x08));
      keyEvent.preventDefault();
    }
  }
  listeners.on(dom.apple2TextScreen, 'keydown', typeOnDisplay);
  listeners.on(dom.apple2HiresCanvas, 'keydown', typeOnDisplay);

  return () => {
    listeners.dispose();
  };
}
