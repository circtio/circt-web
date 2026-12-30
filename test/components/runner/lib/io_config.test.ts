import test from 'node:test';
import assert from 'node:assert/strict';

import { RUNNER_PRESETS, RUNNER_SELECT_OPTIONS, startupRunnerId } from '../../../../app/components/runner/config/presets';
import { resolveRunnerIoConfig } from '../../../../app/components/runner/lib/io_config';

test('a direct link loads only an installed board and preserves the normal default', () => {
  for (const id of ['cpu', 'apple2', 'mos6502', 'riscv', 'riscv_linux', 'gameboy', 'ao486', 'ao486_cpu']) {
    assert.equal(startupRunnerId('?runner=' + id, 'generic'), id);
  }
  for (const search of ['', '?runner=bad', '?runner=generic', '?runner=__proto__', '?runner=https://example.org/rogue.gb']) {
    assert.equal(startupRunnerId(search, 'apple2'), 'apple2');
  }
  assert.equal(RUNNER_PRESETS.gameboy.autoLoadOnBoot, true);
  assert.equal(RUNNER_PRESETS.gameboy.defaults.runOnLoad, true);
});

test('both AO486 boards have distinct selector entries and stable model bindings', () => {
  const boards = RUNNER_SELECT_OPTIONS.filter(option => option.value.startsWith('ao486'));
  assert.deepEqual(boards.map(option => option.value), ['ao486', 'ao486_cpu']);
  assert.match(boards[0].label, /Full system/);
  assert.match(boards[1].label, /CPU only/);
  const { ao486: system, ao486_cpu: cpu } = RUNNER_PRESETS;
  assert.equal(system.id, 'ao486');
  assert.equal(cpu.id, 'ao486_cpu');
  assert.equal(system.simulators.verilator.path, './assets/pkg/ao486_system.wasm');
  assert.equal(cpu.simulators.verilator.path, './assets/pkg/ao486_verilator.wasm');
  assert.equal(resolveRunnerIoConfig(system).keyboard.mode, 'ps2');
  assert.equal(resolveRunnerIoConfig(cpu).keyboard.mode, 'bios');
  assert.notEqual(system.simIrPath, cpu.simIrPath);
  assert.notEqual(system.explorerIrPath, cpu.explorerIrPath);
});

test('DOS links normalize legacy board choices and explicit runner names', () => {
  const resolve = (query: string) => startupRunnerId('?' + query + '&startupKey=off', 'apple2');
  assert.equal(resolve('runner=ao486&demo=dos'), 'ao486');
  assert.equal(resolve('runner=ao486_system&board=cpu'), 'ao486');
  assert.equal(resolve('runner=ao486&demo=dos&board=cpu'), 'ao486_cpu');
  assert.equal(resolve('runner=ao486_cpu&board=system'), 'ao486_cpu');
  assert.equal(resolve('runner=ao486&board=custom'), 'ao486');
  assert.equal(resolve('runner=ao486_custom&board=cpu'), 'apple2');
  assert.equal(resolve('board=cpu'), 'apple2');
  assert.equal(resolve('runner=gameboy&board=cpu'), 'gameboy');
});

test('the Game Boy runner has an LCD, joypad and a default cartridge separate from the boot ROM', () => {
  const preset = RUNNER_PRESETS.gameboy;
  const config = resolveRunnerIoConfig(preset);
  assert.equal(config.enabled, true);
  assert.equal(config.api, 'gameboy');
  assert.equal(config.display.mode, 'gameboy');
  assert.equal(config.display.enabled, true);
  assert.equal(config.keyboard.mode, 'joypad');
  assert.equal(config.keyboard.enabled, true);
  assert.equal(preset.defaultBin.space, 'boot_rom');
  assert.equal(config.rom.path, './assets/fixtures/gameboy/roms/pop.gb');
  assert.equal(preset.preferredBackend, 'verilator');
  for (const id of ['verilator', 'arcilator', 'compiler']) {
    assert.match(preset.checkpointPaths[id], /\.checkpoints$/);
  }
  assert.equal(new Set(Object.values(preset.checkpointPaths)).size, 3);
});

test('resolveRunnerIoConfig falls back to legacy Apple II mapping', () => {
  const config = resolveRunnerIoConfig({
    enableApple2Ui: true,
    romPath: '/roms/apple2.rom'
  });

  assert.equal(config.enabled, true);
  assert.equal(config.api, 'apple2');
  assert.equal(config.display.mode, 'apple2');
  assert.equal(config.keyboard.mode, 'apple2_special');
  assert.equal(config.memory.dumpLength, 48 * 1024);
  assert.equal(config.rom.path, '/roms/apple2.rom');
  assert.equal(config.rom.offset, 0);
});

test('resolveRunnerIoConfig normalizes memory-mapped runner config', () => {
  const config = resolveRunnerIoConfig({
    io: {
      enabled: true,
      api: 'memory',
      memory: {
        dumpStart: 0x200,
        dumpLength: 0x400,
        addressSpace: 0x10000,
        viewMapped: true,
        dumpReadMapped: true,
        directWriteMapped: true
      },
      display: {
        enabled: true,
        mode: 'text',
        text: {
          start: 0x400,
          width: 32,
          height: 16,
          rowStride: 32,
          rowLayout: 'linear'
        }
      },
      keyboard: {
        enabled: true,
        mode: 'memory_mapped',
        dataAddr: 0xFF00,
        strobeAddr: 0xFF02,
        strobeValue: 1
      },
      sound: {
        enabled: true,
        mode: 'memory_mapped',
        addr: 0xFF10,
        mask: 1
      },
      pcSignalCandidates: ['pc_out', 'cpu_pc'],
      watchSignals: ['pc_debug', 'speaker']
    }
  });

  assert.equal(config.enabled, true);
  assert.equal(config.api, 'memory');
  assert.equal(config.display.mode, 'text');
  assert.equal(config.keyboard.dataAddr, 0xFF00);
  assert.equal(config.sound.addr, 0xFF10);
  assert.deepEqual(config.pcSignalCandidates, ['pc_out', 'cpu_pc']);
  assert.deepEqual(config.watchSignals, ['pc_debug', 'speaker']);
});

test('resolveRunnerIoConfig preserves 32-bit full address space for riscv-style memory maps', () => {
  const config = resolveRunnerIoConfig({
    io: {
      enabled: true,
      api: 'generic',
      memory: {
        dumpStart: 0x80000000,
        dumpLength: 1024,
        addressSpace: 0x100000000
      }
    }
  });

  assert.equal(config.memory.dumpStart, 0x80000000);
  assert.equal(config.memory.addressSpace, 0x100000000);
});
