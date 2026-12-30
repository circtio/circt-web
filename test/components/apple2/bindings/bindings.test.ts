import test from 'node:test';
import assert from 'node:assert/strict';

import { bindIoBindings } from '../../../../app/components/apple2/bindings/bindings';

function makeTarget(extra: Record<string, unknown> = {}) {
  return Object.assign(new EventTarget(), extra);
}

function keyboard() {
  const errors: string[] = [];
  const keys: string[] = [];
  const input = Object.assign(new EventTarget(), {
    value: '', selectionStart: 0, selectionEnd: 0, validity: { customError: false },
    message: '',
    setCustomValidity(message: string) { this.message = message; this.validity.customError = !!message; },
    reportValidity() { errors.push(this.message); }
  });
  const canvas = Object.assign(new EventTarget(), {
    ownerDocument: { fullscreenElement: false }, presenting: false,
    closest(selector: string) { return selector === '.presenting' && this.presenting; }
  });
  const send = makeTarget(), clear = makeTarget();
  const config = { mode: 'bios' };
  const dispose = bindIoBindings({
    dom: { apple2KeyInput: input, apple2HiresCanvas: canvas, apple2SendKeyBtn: send, apple2ClearKeysBtn: clear },
    state: { apple2: { ioConfig: { keyboard: config } } },
    apple2: { queueKey: (key: string) => keys.push(key), isUiEnabled: () => true },
    sim: { refreshStatus() {} }, store: {}, scheduleReduxUxSync() {}
  });
  const key = (target: EventTarget, key: string, isComposing = false) =>
    target.dispatchEvent(Object.assign(new Event('keydown', { cancelable: true }), { key, isComposing }));
  const paste = (text: string) => input.dispatchEvent(Object.assign(new Event('paste', { cancelable: true }), {
    clipboardData: { getData: () => text }
  }));
  return { input, canvas, send, clear, config, errors, keys, key, paste, dispose };
}

test('DOS sends a complete printable command and a single Enter, including a blank line', () => {
  const { input, send, errors, keys, key, dispose } = keyboard();
  input.value = 'echo ' + 'x'.repeat(122);
  send.dispatchEvent(new Event('click'));
  assert.match(errors.at(-1)!, /126/);
  assert.equal(input.value.length, 127);
  input.value = 'echo Ł';
  input.dispatchEvent(new Event('input'));
  key(input, 'Enter');
  assert.match(errors.at(-1)!, /ASCII/);
  const command = 'echo MiXeD ~' + 'x'.repeat(114);
  input.value = command;
  input.dispatchEvent(new Event('input'));
  key(input, 'Enter', true);
  assert.equal(keys.length, 0);
  key(input, 'Enter');
  assert.equal(input.value, '');
  send.dispatchEvent(new Event('click'));
  assert.equal(keys.join(''), command + '\r\r');
  dispose();
});

test('DOS validates a pasted replacement before the browser joins lines or truncates a command', () => {
  const { input, clear, config, errors, keys, key, paste, dispose } = keyboard();
  input.value = 'echo OLD!';
  input.selectionStart = 5;
  input.selectionEnd = 8;
  assert.equal(paste('VER\r\nDIR'), false);
  assert.match(errors.at(-1)!, /line breaks/);
  assert.equal(paste('👍'), false);
  assert.match(errors.at(-1)!, /ASCII/);
  assert.equal(paste('x'.repeat(121)), false);
  assert.match(errors.at(-1)!, /126/);
  key(input, 'Enter');
  assert.equal(keys.length, 0, 'no leftover fragment sent');
  assert.equal(input.value, 'echo OLD!');
  assert.equal(paste('x'.repeat(120)), true, 'selection is replaced');
  assert.equal(input.validity.customError, false);
  assert.equal(paste('tab\t'), false);
  clear.dispatchEvent(new Event('click'));
  assert.equal(input.validity.customError, false);
  config.mode = 'uart';
  assert.equal(paste('ls\npwd'), true);
  dispose();
});

test('DOS display preserves case, Enter and Backspace and reserves presentation Escape for the browser', () => {
  const { canvas, config, errors, keys, key, dispose } = keyboard();
  for (const k of ['v', 'E', 'r', 'Backspace', 'Enter', 'Escape']) assert.equal(key(canvas, k), false);
  key(canvas, 'Ł');
  assert.match(errors.at(-1)!, /ASCII/);
  canvas.presenting = true;
  assert.equal(key(canvas, 'Escape'), true);
  canvas.presenting = false;
  canvas.ownerDocument.fullscreenElement = true;
  assert.equal(key(canvas, 'Escape'), true);
  canvas.ownerDocument.fullscreenElement = false;
  config.mode = 'uart';
  assert.equal(key(canvas, 'Escape'), true);
  assert.equal(keys.join(''), 'vEr\b\r\x1b');
  dispose();
});

test('the PS/2 board uses the same printable DOS lines and display keys as the CPU-only runner', () => {
  const { canvas, config, input, send, keys, key, paste, dispose } = keyboard();
  config.mode = 'ps2';
  assert.equal(paste('VER\nDIR'), false);
  input.value = 'Echo pS/2';
  input.dispatchEvent(new Event('input'));
  send.dispatchEvent(new Event('click'));
  for (const k of ['a', 'Backspace', 'Escape']) assert.equal(key(canvas, k), false);
  assert.equal(keys.join(''), 'Echo pS/2\ra\b\x1b');
  dispose();
});

test('bindIoBindings sends a line on a serial console and a single key on other boards', () => {
  const input = Object.assign(new EventTarget(), { value: 'ls' });
  const button = makeTarget();
  const clear = makeTarget();
  const dom = { apple2KeyInput: input, apple2SendKeyBtn: button, apple2ClearKeysBtn: clear };
  const keys: string[] = [];
  const state = { apple2: { ioConfig: { keyboard: { mode: 'uart' } }, keyQueue: [] } };
  const teardown = bindIoBindings({
    dom, state, apple2: { queueKey: (key: string) => keys.push(key) },
    sim: { refreshStatus() {} }, store: {}, scheduleReduxUxSync() {}
  });
  button.dispatchEvent(new Event('click'));
  assert.equal(input.value, '');
  assert.deepEqual(keys, ['l', 's', '\r']);
  input.value = 'discard';
  clear.dispatchEvent(new Event('click'));
  assert.equal(input.value, '');
  state.apple2.ioConfig.keyboard.mode = 'apple2_special';
  input.value = 'A';
  button.dispatchEvent(new Event('click'));
  assert.deepEqual(keys, ['l', 's', '\r', 'A']);
  teardown();
});

test('bindIoBindings wires hires toggle and cleanup', () => {
  const calls: Array<[name: string, ...args: unknown[]]> = [];
  const dom = {
    toggleHires: makeTarget({ checked: false }),
    toggleColor: makeTarget({ checked: false }),
    toggleSound: makeTarget({ checked: false }),
    clockSignal: makeTarget(),
    apple2SendKeyBtn: makeTarget(),
    apple2KeyInput: makeTarget({ value: '' }),
    apple2ClearKeysBtn: makeTarget(),
    apple2TextScreen: makeTarget()
  };

  const state = {
    apple2: {
      displayHires: false,
      displayColor: false,
      soundEnabled: false,
      keyQueue: []
    }
  };

  const apple2 = {
    setSoundEnabled: async () => {},
    updateSpeakerAudio: () => {},
    updateIoToggleUi: () => calls.push(['updateIoToggleUi']),
    refreshScreen: () => calls.push(['refreshApple2Screen']),
    queueKey: () => {},
    isUiEnabled: () => true
  };

  const teardown = bindIoBindings({
    dom,
    state,
    apple2,
    sim: {
      refreshStatus: () => {}
    },
    store: {
      setApple2DisplayHiresState: (value: boolean) => calls.push(['setHires', value]),
      setApple2DisplayColorState: (value: boolean) => calls.push(['setColor', value])
    },
    scheduleReduxUxSync: (reason: string) => calls.push(['sync', reason])
  });

  dom.toggleHires.dispatchEvent(new Event('change'));
  assert.deepEqual(calls, [
    ['setHires', false],
    ['setColor', false],
    ['updateIoToggleUi'],
    ['refreshApple2Screen'],
    ['sync', 'toggleHires']
  ]);

  teardown();
  dom.toggleHires.dispatchEvent(new Event('change'));
  assert.equal(calls.length, 5);
});
