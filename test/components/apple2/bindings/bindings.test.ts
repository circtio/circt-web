import test from 'node:test';
import assert from 'node:assert/strict';

import { bindIoBindings } from '../../../../app/components/apple2/bindings/bindings';

function makeTarget(extra: Record<string, unknown> = {}) {
  return Object.assign(new EventTarget(), extra);
}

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
