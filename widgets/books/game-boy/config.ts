import type { Book } from '../types';

const config: Book = {
  id: 'game-boy', demo: 'gameboy', preset: 'palette', title: 'Joypad to LCD',
  unit: 'dot', limit: 206_555,
  inputs: [
    { name: 'program', label: 'Cartridge', value: 0, choices: [
      [0, 'Poll P1'], [1, 'VBlank handler'], [2, 'Peripheral test']
    ] },
    { name: 'button', label: 'Hold for frame 2', value: 1, choices: [[0, 'None'], [1, 'Right'], [16, 'A']] },
    { name: 'row', label: 'P1 select', value: 0x20, choices: [
      [0x20, 'Directions'], [0x10, 'Actions'], [0x30, 'Neither']
    ] },
    { name: 'tile', label: 'Tile byte', value: 0x55, min: 0, max: 255, hex: 2 },
    { name: 'palette', label: 'Pressed BGP', value: 0xe4, min: 0, max: 255, hex: 2 },
    { name: 'route', label: 'Channel 1', value: 0x10, visibleWhen: { program: 2 },
      choices: [[0x10, 'Left'], [1, 'Right'], [0x11, 'Both'], [0, 'Off']] },
    { name: 'timer', label: 'Timer', value: 5, visibleWhen: { program: 2 },
      choices: [[5, 'DIV bit 3'], [0, 'Off']] }
  ],
  readings: [
    { pin: 'debug_pc', label: 'PC', hex: 4 }, { pin: 'debug_acc', label: 'A', hex: 2 },
    { pin: 'ly', label: 'Line' }, { pin: 'frame', label: 'Frames' },
    { pin: 'changed', label: 'Δ pixels' }, { pin: 'from_first', label: 'Δ vs first' }
  ],
  checkpoints: [
    { id: 'reset', label: 'Reset released', tick: 0,
      probes: ['boot_rom_do', 'boot_rom_addr', 'debug_pc', 'joystick', 'lcd_on'],
      expect: { debug_pc: 0, boot_rom_do: 0x21, joystick: 0xff, lcd_on: 0 } },
    { id: 'fetch', label: 'First opcode', tick: 2,
      probes: ['debug_ir', 'debug_t_state', 'debug_m_cycle', 'debug_pc', 'boot_rom_do', 'debug_clken'],
      expect: { debug_pc: 0, debug_ir: 0x21, debug_t_state: 3, debug_m_cycle: 1 } },
    { id: 'decrement', label: 'DEC B', tick: 38,
      probes: ['debug_alu_result', 'debug_alu_op', 'debug_b', 'debug_f', 'debug_ir', 'debug_t_state'],
      expect: { debug_b: 16, debug_alu_op: 2, debug_alu_result: 15, debug_ir: 5 } },
    { id: 'tile', label: 'End of tile loop', tick: 408,
      probes: ['debug_l', 'debug_h', 'debug_b', 'debug_pc', 'debug_ir', 'debug_acc'],
      expect: { debug_pc: 11, debug_h: 0x80, debug_l: 16, debug_b: 0, debug_acc: 0x55 } },
    { id: 'handoff', label: 'Cartridge fetch', tick: 486,
      probes: ['cart_do', 'cart_rd', 'ext_bus_addr', 'ext_bus_a15', 'debug_pc', 'debug_ir'],
      expect: { cart_rd: 1, ext_bus_addr: 0x100, cart_do: 0x3e, debug_pc: 0x100, debug_ir: 0x3e } },
    { id: 'pixels', label: 'First pixel pair', tick: 539,
      probes: ['lcd_data_gb', 'lcd_clkena', 'lcd_mode', 'lcd_ce', 'lcd_on'],
      expect: { lcd_data_gb: 3, lcd_clkena: 1, lcd_mode: 3, ly: 0 } },
    { id: 'blanking', label: 'Horizontal blank', tick: 698,
      probes: ['lcd_clkena', 'lcd_mode', 'lcd_data_gb', 'lcd_vsync', 'lcd_ce'],
      expect: { lcd_clkena: 0, lcd_mode: 0, ly: 0 } },
    { id: 'devices', label: 'Serial and timer requests', tick: 4816, inputs: { program: 2 },
      probes: ['debug_acc', 'debug_b', 'debug_ir', 'debug_pc', 'audio_l', 'audio_r'],
      expect: { debug_acc: 0xec, debug_b: 0xff, audio_l: 0x700, audio_r: 0 } },
    { id: 'joypad', label: 'Read Right', tick: 66_115,
      probes: ['joystick', 'debug_acc', 'debug_pc', 'debug_ir', 'debug_m_cycle', 'lcd_vsync'],
      expect: { joystick: 0xfe, debug_acc: 0xee, debug_pc: 0x106, frame: 1 } },
    { id: 'palette', label: 'Frame 2 starts', tick: 70_761,
      probes: ['lcd_data_gb', 'lcd_clkena', 'lcd_mode', 'debug_acc', 'joystick'],
      expect: { debug_acc: 0xe4, lcd_data_gb: 0, lcd_clkena: 1, frame: 1 } },
    { id: 'frames', label: 'Three VBlanks', tick: 206_555, inputs: { program: 1 },
      probes: ['lcd_vsync', 'debug_halt_n', 'debug_pc', 'debug_sp', 'debug_acc', 'joystick'],
      expect: { frame: 3, changed: 11_520, from_first: 0, debug_sp: 0xfffe, joystick: 0xff } }
  ],
  tests: [
    { name: 'Reverse both tile planes', tick: 538, inputs: { tile: 0xaa },
      expect: { lcd_data_gb: 3, lcd_clkena: 1 } },
    { name: 'Route right, disable timer', tick: 4816, inputs: { program: 2, route: 1, timer: 0 },
      expect: { audio_l: 0, audio_r: 0x700, debug_acc: 0xe8 } },
    { name: 'Ignore A on direction row', tick: 66_115, inputs: { button: 16 },
      expect: { joystick: 0xef, debug_acc: 0xef } },
    { name: 'Push the return address', tick: 66_127, inputs: { program: 1 },
      expect: { debug_pc: 0x40, debug_sp: 0xfffc } },
    { name: 'Keep the original palette', tick: 136_331, inputs: { palette: 0xe6 },
      expect: { frame: 2, changed: 0 } },
    { name: 'Restore the first frame', tick: 206_555, inputs: { program: 1 },
      expect: { frame: 3, changed: 11_520, from_first: 0 } }
  ]
};
export default config;
