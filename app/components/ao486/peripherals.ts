import { bootFiles } from './boot_progress';
import { Floppy } from './floppy';
import { videoBios } from './text';

// Set 1 make codes, with the US-layout shifted and unshifted legends.
const scans = new Uint8Array(128);
function keyRow(first: number, row: string) {
  for (let i = 0; i < row.length; i++) scans[row.charCodeAt(i)] = first + i;
}
keyRow(0x01, '\x1b');
keyRow(0x02, '1234567890-=');
keyRow(0x02, '!@#$%^&*()_+');
keyRow(0x10, 'qwertyuiop[]');
keyRow(0x10, 'QWERTYUIOP{}');
keyRow(0x1e, "asdfghjkl;'`");
keyRow(0x1e, 'ASDFGHJKL:"~');
keyRow(0x2b, '\\zxcvbnm,./');
keyRow(0x2b, '|ZXCVBNM<>?');
keyRow(0x0e, '\b\t');
keyRow(0x1c, '\r');
keyRow(0x39, ' ');

function bcd(value: number) {
  return (Math.floor(value / 10) << 4) | (value % 10);
}

function initialCmos() {
  const now = new Date();
  const cmos = new Uint8Array(128);
  const hours = now.getUTCHours(), minutes = now.getUTCMinutes();
  const seconds = now.getUTCSeconds() || (!hours && !minutes ? 1 : 0);
  cmos.set([bcd(seconds), 0, bcd(minutes), 0, bcd(hours), 0, bcd(now.getUTCDay() || 7),
    bcd(now.getUTCDate()), bcd(now.getUTCMonth() + 1), bcd(now.getUTCFullYear() % 100)]);
  cmos.set([0x26, 0x02, 0, 0x80], 0x0a);
  cmos.set([0x40, 0, 0xf0, 0, 0x0d, 0x80, 0x02, 0, 0xfc, 0x2f, 0, 0, 4, 0x10], 0x10);
  cmos.set([0xc8, 0, 4, 0x3f], 0x20);
  cmos[0x2d] = 0x20;
  cmos.set([0, 0xfc, bcd(Math.floor(now.getUTCFullYear() / 100)), 0, 0, 7, 0, 0x20, 0x20], 0x30);
  cmos[0x3d] = 0x2f;
  cmos[0x5c] = 7;
  return cmos;
}

// I/O side of the AO486 HDL runner. The ROM's INT 10h/13h/16h/1Ah
// stubs exchange little-endian register pairs through ports ED0h–F16h.
export class PcPeripherals {
  private readonly floppy: Floppy;
  private readonly cmos = initialCmos();
  private cmosIndex = 0;
  private mask = 0xff;
  private slaveMask = 0xff;
  private pending = 0;
  private servicing = 0;
  private reload = 0;
  private counter = 0;
  private access = 3;
  private low = -1;
  private readonly bios = new DataView(new ArrayBuffer(0xf17));
  private readonly keys = new Uint16Array(1024);
  private head = 0;
  private queued = 0;
  keyCount = 0;
  startupKeySent = false;

  constructor(readonly ram: Uint8Array, readonly disk: Uint8Array, private readonly autoStartupKey = true) {
    this.floppy = new Floppy(ram, disk, () => { this.pending |= 1 << 6; });
  }

  get bootFile() { return this.floppy.bootFile; }
  get readCount() { return this.floppy.readCount; }
  get lastSector() { return this.floppy.lastSector; }
  readonly writeCount = 0; // Both BIOS and FDC expose read-only floppy media.

  seedPostInit() {
    this.mask = 0xb8;
    this.counter = this.reload = 65536;
  }

  tick() {
    if (this.counter && --this.counter === 0) {
      this.counter = this.reload;
      // The guest timer ISR updates the BIOS data area at 046Ch.
      this.pending |= 1;
    }
  }

  irqVector() {
    const ready = this.pending & ~this.mask & ~this.servicing;
    return ready ? 8 + 31 - Math.clz32(ready & -ready) : -1;
  }

  acknowledge() {
    const ready = this.pending & ~this.mask & ~this.servicing;
    const bit = ready & -ready;
    this.pending &= ~bit;
    this.servicing |= bit;
  }

  enqueue(byte: number) {
    if (byte === 10) byte = 13;
    const scan = scans[byte];
    if (!scan || this.queued === this.keys.length) return false;
    this.keys[(this.head + this.queued) % this.keys.length] = (scan << 8) | byte;
    this.queued++;
    this.keyCount++;
    return true;
  }

  private key(consume: boolean) {
    if (!this.queued) return 0;
    const value = this.keys[this.head];
    if (consume) {
      this.head = (this.head + 1) % this.keys.length;
      this.queued--;
    }
    return value;
  }

  read(port: number, length: number) {
    let value = 0;
    for (let i = 0; i < Math.min(length, 4); i++) value |= this.readByte(port + i) << (8 * i);
    return value >>> 0;
  }

  write(port: number, length: number, value: number) {
    for (let i = 0; i < Math.min(length, 4); i++) this.writeByte(port + i, (value >>> (8 * i)) & 255);
  }

  private readByte(port: number) {
    if ((port >= 0xedc && port <= 0xedd) || (port >= 0xeea && port <= 0xef1) ||
        (port >= 0xefc && port <= 0xefe) || (port >= 0xf08 && port <= 0xf0e) ||
        (port >= 0xf10 && port <= 0xf16)) return this.bios.getUint8(port);
    if (port >= 0x3c0 && port <= 0x3cf) return 0;
    switch (port) {
      case 0x20: return this.pending;
      case 0x21: return this.mask;
      case 0xa1: return this.slaveMask;
      case 0x40: return this.counter & 255;
      case 0x43: return 0x36;
      case 0x60: return this.key(true) >> 8;
      case 0x61: return 0x20;
      case 0x64: return this.queued ? 0x19 : 0x18;
      case 0x70: return this.cmosIndex;
      case 0x71: return this.cmos[this.cmosIndex];
      case 0x3da: return 8;
      case 0x3b4: case 0x3b5: case 0x3d4: case 0x3d5: return 0;
      default: return this.floppy.read(port);
    }
  }

  private writeByte(port: number, byte: number) {
    if ((port >= 0xed0 && port < 0xeda) || (port >= 0xee0 && port < 0xee8) ||
        (port >= 0xef2 && port < 0xef6) || (port >= 0xef8 && port < 0xefa) ||
        (port >= 0xf00 && port < 0xf06)) {
      this.bios.setUint8(port, byte);
      return;
    }
    switch (port) {
      case 0x20: if (byte & 0x20) this.servicing &= this.servicing - 1; break;
      case 0x21: this.mask = byte; break;
      case 0xa1: this.slaveMask = byte; break;
      case 0x40: this.programTimer(byte); break;
      case 0x43:
        if (byte < 0x40) {
          this.access = byte >> 4;
          this.low = -1;
        }
        break;
      case 0x70: this.cmosIndex = byte & 0x7f; break;
      case 0x71: this.cmos[this.cmosIndex] = byte; break;
      case 0xeda: {
        const r = this.floppy.bios(this.word(0xed0), this.word(0xed2), this.word(0xed4), this.word(0xed6), this.word(0xed8));
        this.result(0xedc, r.ax);
        this.result(0xf10, r.bx, r.cx, r.dx);
        this.bios.setUint8(0xf16, r.carry);
        break;
      }
      case 0xee8: {
        const r = videoBios(this.ram, this.word(0xee0), this.word(0xee2), this.word(0xee4), this.word(0xee6),
          this.word(0xef2), this.word(0xef4));
        this.result(0xeea, r.ax, r.bx, r.cx, r.dx);
        break;
      }
      case 0xefa: {
        const fn = this.bios.getUint8(0xef9);
        const poll = fn === 1 || fn === 0x11;
        // DOS polls INT 16h for startup keys after reading CONFIG.SYS.
        // Backspace ends the wait without submitting a blank command at
        // the prompt. A user key always takes priority, even if consumed.
        if (poll && this.autoStartupKey && !this.keyCount && bootFiles[this.bootFile] === 'CONFIG.SYS') {
          this.startupKeySent = this.enqueue(8);
        }
        const key = fn === 0 || fn === 0x10 ? this.key(true) : poll ? this.key(false) : 0;
        this.result(0xefc, key);
        this.bios.setUint8(0xefe, Number(!!key || fn === 2));
        break;
      }
      case 0xf06: this.timeBios(); break;
      default: this.floppy.write(port, byte);
    }
  }

  private word(port: number) { return this.bios.getUint16(port, true); }
  private result(port: number, ...words: number[]) {
    for (const word of words) {
      this.bios.setUint16(port, word, true);
      port += 2;
    }
  }

  private programTimer(byte: number) {
    if (!this.access) return;
    if (this.access === 1) this.reload = (this.reload & 0xff00) | byte;
    else if (this.access === 2) this.reload = (byte << 8) | (this.reload & 255);
    else if (this.low < 0) { this.low = byte; return; }
    else {
      this.reload = (byte << 8) | this.low;
      this.low = -1;
    }
    if (!this.reload) this.reload = 65536;
    this.counter = this.reload;
  }

  private timeBios() {
    const cmos = this.cmos;
    const ram = this.ram;
    switch (this.bios.getUint8(0xf01)) {
      case 0:
        this.result(0xf08, ram[0x470], (ram[0x46f] << 8) | ram[0x46e], (ram[0x46d] << 8) | ram[0x46c]);
        ram[0x470] = 0;
        break;
      case 1:
        ram.set([this.bios.getUint8(0xf04), this.bios.getUint8(0xf05), this.bios.getUint8(0xf02),
          this.bios.getUint8(0xf03), 0], 0x46c);
        this.result(0xf08, 0, 0, 0);
        break;
      case 2: this.result(0xf08, 0, (cmos[4] << 8) | cmos[2], cmos[0] << 8); break;
      case 4: this.result(0xf08, 0, (cmos[0x32] << 8) | cmos[9], (cmos[8] << 8) | cmos[7]); break;
      default: this.result(0xf08, this.word(0xf00), this.word(0xf02), this.word(0xf04));
    }
  }
}
