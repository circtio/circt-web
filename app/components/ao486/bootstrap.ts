import { boot0Address, boot1Address, int19, patches, sectorCopies, vectorRuns } from './boot_patches';

const ivt = new Uint8Array(0x400);
const vectors = new DataView(ivt.buffer);
for (const [first, last, pointer] of vectorRuns) {
  for (let n = first; n <= last; n++) vectors.setUint32(n * 4, pointer, true);
}

// CPU stores and floppy DMA share the same read-only ROM windows.
export function isRom(address: number) {
  return (address >= boot1Address && address < boot1Address + 0x8000)
    || (address >= boot0Address && address < boot0Address + 0x10000);
}

// Match IrRunner#load_bios and #load_dos on a fresh PC with one 1.44 MiB
// floppy. Keep the original ROMs and disk intact for subsequent cold resets.
export function prepareBoot(ram: Uint8Array, boot0: Uint8Array, boot1: Uint8Array, disk: Uint8Array): void {
  if (ram.length < 0x100000) throw new RangeError('AO486 requires at least 1 MiB of RAM');
  if (boot0.length !== 0x10000) throw new RangeError('Expected 64 KiB boot0.rom');
  if (boot1.length !== 0x8000) throw new RangeError('Expected 32 KiB boot1.rom');
  if (disk.length !== 1440 * 1024) throw new RangeError('Expected a 1.44 MiB DOS floppy image');

  ram.set(boot0, boot0Address);
  ram.set(boot1, boot1Address);
  ram.set(ivt);
  for (const [address, hex] of patches) {
    for (let i = 0; i < hex.length; i += 2) {
      ram[address + i / 2] = Number.parseInt(hex.slice(i, i + 2), 16);
    }
  }
  ram.copyWithin(int19.target, int19.source, int19.source + int19.size);
  const sector = disk.subarray(0, 512);
  for (const address of sectorCopies) ram.set(sector, address);
}

// The host restores the prepared IVT once after POST clears low memory.
// Check both the writeback and decode EIP after the rising clock edge.
export function isPostInitEip(eip: number): boolean {
  return (eip >= 0x8bf3 && eip <= 0x8c03) || (eip >= 0xe0cc && eip <= 0xe0d4)
    || (eip >= 0x1080 && eip <= 0x10ee);
}

// Called immediately after a write to the INT 12h vector. A DOS loader
// may have saved its own hook as the pointer it chains to via JMP FAR
// CS:[offset - 4]. Repair only that exact loop, leaving guest hooks intact.
export function checkInt12Chain(ram: Uint8Array): void {
  const data = new DataView(ram.buffer, ram.byteOffset, ram.byteLength);
  const pointer = data.getUint32(0x48, true);
  const offset = pointer & 0xffff;
  const target = (pointer >>> 16) * 16 + offset;
  if (offset < 4 || target + 5 > ram.length) return;
  if (ram[target] === 0x2e && ram[target + 1] === 0xff && ram[target + 2] === 0x2e
    && data.getUint16(target + 3, true) === offset - 4 && data.getUint32(target - 4, true) === pointer) {
    data.setUint32(target - 4, vectors.getUint32(0x48, true), true);
  }
}
