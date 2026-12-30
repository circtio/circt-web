import { isRom } from './bootstrap';
import { bootSectors } from './boot_progress';

// The DOS host BIOS and the hardware floppy controller read the same
// write-protected 1.44 MiB image. BIOS sector numbers start at one.
const SECTOR = 512;
const TRACK = 18;
const HEADS = 2;
const COMMAND_LENGTH: Record<number, number> = { 0x03: 3, 0x06: 9, 0x07: 2, 0x0f: 3 };

function lba(cylinder: number, head: number, sector: number) {
  return (cylinder * HEADS + head) * TRACK + sector - 1;
}

export class Floppy {
  readCount = 0;
  lastSector = -1;
  bootFile = 0;
  private readonly bootSectors: Uint8Array;
  private dor = 0;
  private cylinder = 0;
  private status = 0x80;
  private readonly command: number[] = [];
  private result: number[] = [];
  private dmaLow = true;
  private dmaMasked = true;
  private dmaAddress = 0;
  private dmaCount = 0;
  private dmaPage = 0;

  constructor(private ram: Uint8Array, private disk: Uint8Array, private irq: () => void) {
    this.bootSectors = bootSectors(disk);
  }

  private transfer(drive: number, first: number, address: number, length: number) {
    // The native runner zero-fills sparse or absent sectors. Clip the
    // transfer to the guest's RAM even for an invalid DMA page register.
    const size = Math.min(length, this.ram.length - address);
    if (size <= 0) return;
    const start = first * SECTOR;
    const bytes = drive & 1 ? 0 : Math.max(0, Math.min(size, this.disk.length - start));
    for (let i = 0; i < size; i++) {
      if (!isRom(address + i)) this.ram[address + i] = i < bytes ? this.disk[start + i] : 0;
    }
    if (bytes) {
      const sectors = Math.ceil(bytes / SECTOR);
      this.readCount += sectors;
      this.lastSector = first + sectors - 1;
      for (let i = first; i <= this.lastSector; i++) {
        this.bootFile = Math.max(this.bootFile, this.bootSectors[i]);
      }
    }
  }

  bios(ax: number, bx: number, cx: number, dx: number, es: number) {
    const fn = ax >> 8;
    const count = ax & 255;
    const dl = dx & 255;
    // In the absence of a hard disk both BIOS boot aliases select A:.
    const drive = dl === 0x80 || dl === 0x81 ? 0 : dl;
    const error = (status: number) => {
      this.ram[0x441] = status;
      return { ax: status << 8, bx, cx, dx, carry: Number(status !== 0) };
    };
    if (fn === 1) return error(this.ram[0x441]);
    if (fn === 3) return error(3); // Floppy writes are protected.
    if (fn === 0x15) return { ax: drive <= 1 ? 0x0100 : 0, bx, cx, dx, carry: 0 };
    if (drive > 1) {
      if (fn === 0 || fn === 2) this.ram.fill(0, 0x442, 0x449);
      return error(1);
    }
    switch (fn) {
      case 0:
        this.ram.set([0, 0x20, 0, 0, 0, 0, 0, 0], 0x441);
        this.ram[0x494 + drive] = 0;
        break;
      case 2: {
        const cylinder = (cx >> 8) | ((cx & 0xc0) << 2);
        const head = dx >> 8, sector = cx & 0x3f;
        if (!count || !sector || sector > TRACK || head >= HEADS) return error(1);
        const first = lba(cylinder, head, sector);
        this.transfer(drive, first, (es << 4) + bx, count * SECTOR);
        const last = first + count - 1;
        const c = Math.floor(last / (HEADS * TRACK)), h = Math.floor(last / TRACK) % HEADS;
        const s = last % TRACK + 1;
        this.ram.set([0, 0x20 | h, 0, 0, c, h, s, 2], 0x441);
        this.ram[0x494 + drive] = c;
        return { ax: count, bx, cx: ((c & 255) << 8) | ((c >> 2) & 0xc0) | s, dx: (h << 8) | dl, carry: 0 };
      }
      case 8:
        this.ram[0x441] = 0;
        bx = 0x0400;
        cx = (79 << 8) | TRACK;
        dx = 0x0101;
        break;
      case 0x16: return error(6); // Disk change line.
      default: return error(1);
    }
    return { ax: 0, bx, cx, dx, carry: 0 };
  }

  read(port: number) {
    switch (port) {
      case 0x3f2: return this.dor;
      case 0x3f4: return this.result.length ? 0xd0 : 0x80;
      case 0x3f5: return this.result.shift() ?? 0;
      case 0x3f7: return this.disk.length && !(this.dor & 1) ? 0x80 : 0;
      default: return 0xff;
    }
  }

  write(port: number, byte: number) {
    switch (port) {
      case 0x04:
      case 0x05: {
        const old = port === 4 ? this.dmaAddress : this.dmaCount;
        const value = this.dmaLow ? (old & 0xff00) | byte : (old & 255) | (byte << 8);
        if (port === 4) this.dmaAddress = value;
        else this.dmaCount = value;
        this.dmaLow = !this.dmaLow;
        break;
      }
      case 0x81: this.dmaPage = byte; break;
      case 0x0a: if ((byte & 3) === 2) this.dmaMasked = !!(byte & 4); break;
      case 0x0c: this.dmaLow = true; break;
      case 0x0d: this.dmaLow = this.dmaMasked = true; break;
      case 0x3f2:
        if (!(this.dor & 4) && byte & 4) {
          this.status = 0x20;
          this.irq();
        }
        this.dor = byte;
        break;
      case 0x3f5: this.commandByte(byte); break;
    }
  }

  private commandByte(byte: number) {
    const cmd = this.command;
    if (!cmd.length) this.result.length = 0;
    cmd.push(byte);
    const op = cmd[0] & 0x1f;
    if (cmd.length < (COMMAND_LENGTH[op] ?? 1)) return;
    if (op === 8) {
      this.result = [this.status, this.cylinder];
    } else if (op === 7 || op === 15) {
      this.cylinder = op === 7 ? 0 : cmd[2];
      this.status = 0x20;
      this.irq();
    } else if (op === 6) {
      const drive = cmd[1] & 3, head = cmd[3], sector = Math.max(cmd[4], 1);
      const end = Math.max(cmd[6], sector);
      this.cylinder = cmd[2];
      if (!this.dmaMasked) {
        const size = 128 << Math.min(cmd[5], 7);
        const length = Math.min((end - sector + 1) * size, this.dmaCount + 1);
        this.transfer(drive, lba(this.cylinder, head, sector), (this.dmaPage << 16) | this.dmaAddress, length);
        this.dmaAddress = (this.dmaAddress + length) & 0xffff;
        this.dmaCount -= length - 1;
      }
      this.status = 0x20 | drive;
      this.result = [this.status, 0, 0, this.cylinder, head, end, cmd[5]];
      this.irq();
    }
    cmd.length = 0;
  }
}
