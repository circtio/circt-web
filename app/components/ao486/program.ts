import type { WasmIrSimulator } from '../sim/runtime/wasm_ir_simulator';
import { Ao486Pc, type BootMedia } from './pc';
import { Ao486System } from './system';

const segmentBase = 0x20000;
const word = (n: number) => [n & 255, (n >> 8) & 255];

// Start with a private reset ROM and a blank floppy. This is bare metal.
// The original BIOS, video firmware and read-only DOS disk stay untouched.
function startup(entry: number): BootMedia {
  const boot0 = new Uint8Array(65536);
  boot0.set([0xea, 0x00, 0x30, 0, 0xf0], 0xfff0); // jmp f000:3000
  const code = [0xfa, 0xfc]; // cli / cld
  // Configure the VGA text aperture through the board's I/O bus. Character
  // and attribute bytes must reach the hardware's odd/even plane RAM.
  const out = (port: number, byte: number) => code.push(0xba, ...word(port), 0xb0, byte, 0xee);
  out(0x3c2, 0x03); // enable RAM, color addressing
  out(0x3c4, 2); out(0x3c5, 3); // plane mask
  out(0x3c4, 4); out(0x3c5, 2); // odd/even
  out(0x3ce, 5); out(0x3cf, 0x10);
  out(0x3ce, 6); out(0x3cf, 0x0e); // B800:0000
  out(0x3ce, 8); out(0x3cf, 0xff); // bit mask
  code.push(
    0xb8, ...word(segmentBase >> 4), // mov ax,2000h
    0x8e, 0xd8, 0x8e, 0xc0, 0x8e, 0xd0, // DS, ES and SS
    0xbc, 0xfe, 0xff, 0x31, 0xc0, // mov sp,fffeh / xor ax,ax
    0xea, ...word(entry - segmentBase), ...word(segmentBase >> 4)
  );
  boot0.set(code, 0x3000);
  return { boot0, boot1: new Uint8Array(32768), disk: new Uint8Array(1474560) };
}

export function startRealMode(sim: WasmIrSimulator, system: boolean,
  { address, entry, bytes }: { address: number; entry: number; bytes: Uint8Array }) {
  if (!Number.isInteger(address) || !Number.isInteger(entry) || address < segmentBase ||
      address + bytes.length > segmentBase + 0x10000 || entry < address || entry >= address + bytes.length) {
    throw new Error('Program must fit in real-mode segment 2000h');
  }
  const media = startup(entry);
  if (system) {
    const board = new Ao486System(sim, media, false);
    const copy = sim.instance.exports.ao486_load_program;
    if (!sim.withAllocatedBytes(bytes, (ptr: number, size: number) => copy(sim.ctx, address, ptr, size))) {
      throw new Error('Failed to load AO486 RAM during reset');
    }
    return board;
  }
  sim.reset();
  const pc = new Ao486Pc(sim, media, false);
  pc.ram.fill(0);
  pc.ram.set(media.boot0, 0xf0000);
  pc.ram.set(bytes, address);
  return pc;
}
