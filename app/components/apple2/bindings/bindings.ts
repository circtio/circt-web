import { createListenerGroup } from '../../../core/bindings/listener_group';
import { isDosKeyboard } from '../../runner/lib/io_config';

const unsupportedDosCharacter = /[^\x20-\x7e]/;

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

  const input = dom.apple2KeyInput as HTMLInputElement;
  const keyboardMode = () => state.apple2.ioConfig?.keyboard?.mode;

  function validateDosLine(line: string) {
    let error = '';
    if (/[\r\n]/.test(line)) error = 'Enter one DOS command without line breaks.';
    else if (line.length > 126) error = 'A DOS command can have at most 126 characters.';
    else if (unsupportedDosCharacter.test(line)) error = 'Use printable ASCII characters for DOS commands.';
    input.setCustomValidity(error);
    if (error) input.reportValidity();
    return !error;
  }

  listeners.on(input, 'paste', event => {
    if (!isDosKeyboard(keyboardMode())) return;
    // A single-line HTML input removes line breaks before firing input.
    // Check the complete replacement before it can join separate commands.
    const text = (event as ClipboardEvent).clipboardData?.getData('text/plain');
    if (!text) return;
    const start = input.selectionStart ?? input.value.length;
    const end = input.selectionEnd ?? start;
    if (!validateDosLine(input.value.slice(0, start) + text + input.value.slice(end))) event.preventDefault();
  });

  listeners.on(input, 'input', () => {
    if (isDosKeyboard(keyboardMode())) input.setCustomValidity('');
  });

  function sendInput(enter: boolean) {
    const raw = input.value;
    const mode = keyboardMode();
    if (isDosKeyboard(mode)) {
      // Don't submit a leftover fragment after rejecting a paste.
      if (input.validity.customError) { input.reportValidity(); return; }
      if (!validateDosLine(raw)) return;
    }
    if (mode === 'uart' || isDosKeyboard(mode)) {
      // Touch keyboards need an editable field to compose a shell command.
      // The worker batches the characters sent in the same task.
      for (const key of raw) apple2.queueKey(key);
      apple2.queueKey('\r');
    } else if (raw || enter) {
      apple2.queueKey(raw ? raw[0] : '\r');
    }
    input.value = '';
  }

  listeners.on(dom.apple2SendKeyBtn, 'click', () => sendInput(false));
  listeners.on(input, 'keydown', (event) => {
    const keyEvent = event as KeyboardEvent;
    if (keyEvent.key === 'Enter' && !keyEvent.isComposing) {
      keyEvent.preventDefault();
      sendInput(true);
    }
  });

  listeners.on(dom.apple2ClearKeysBtn, 'click', () => {
    input.value = '';
    if (isDosKeyboard(keyboardMode())) input.setCustomValidity('');
    state.apple2.keyQueue = [];
    sim.refreshStatus();
  });

  function typeOnDisplay(event: Event) {
    const keyEvent = event as KeyboardEvent;
    if (!apple2.isUiEnabled() || keyEvent.defaultPrevented || keyEvent.altKey || keyEvent.metaKey || keyEvent.ctrlKey) {
      return;
    }
    if (isDosKeyboard(keyboardMode())) {
      if (keyEvent.isComposing) return;
      if (keyEvent.key === 'Escape') {
        const display = event.currentTarget as HTMLElement;
        if (display.ownerDocument?.fullscreenElement || display.closest?.('.presenting')) return;
        apple2.queueKey('\x1b');
        keyEvent.preventDefault();
        return;
      }
      if (keyEvent.key.length === 1 && unsupportedDosCharacter.test(keyEvent.key)) {
        validateDosLine(keyEvent.key);
        keyEvent.preventDefault();
        return;
      }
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
