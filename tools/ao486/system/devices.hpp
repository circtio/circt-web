#pragma once

#include <cstdint>
#include <cstring>

// External connections to MiSTer's system.v. The FDC, DMA, RTC, 8042 and
// interrupt controllers stay in the design. No guest ports or RAM are touched.
struct Devices {
  uint32_t sectors_read = 0, last_lba = 0xffffffffu, boot_file = 0;
  uint32_t keys = 0, errors = 0;
  uint32_t config_ticks = 0;
  bool startup_key_sent = false;

  // The caller owns the read-only 1.44 MB image throughout the run. Call
  // drive/sample on both sides of every rising edge, including during reset.
  void reset(const uint8_t* disk, uint32_t clock_hz, uint32_t ram_mb = 16) {
    *this = Devices{};
    image = disk;
    if (image) index_files();
    // PS/2 at 12.5 kHz. Leave headroom for the RTL's 16-clock input filter.
    half_period = clock_hz / 25000;
    if (half_period < 32) half_period = 32;

    // Deterministic BCD power-on date, Thursday 1 January 2026 at noon.
    cmos[4] = 0x12;
    cmos[6] = 5;
    cmos[7] = cmos[8] = 1;
    cmos[9] = 0x26;
    cmos[10] = 0x26;
    cmos[11] = 2;
    cmos[13] = 0x80;
    cmos[0x32] = cmos[0x37] = 0x20;
    cmos[0x10] = disk ? 0x40 : 0; // 1.44 MB drive A
    cmos[0x14] = disk ? 0x0d : 0x0c;
    const auto word = [&](unsigned i, uint32_t v) {
      cmos[i] = uint8_t(v);
      cmos[i + 1] = uint8_t(v >> 8);
    };
    word(0x15, 640);
    const uint32_t extended = (ram_mb > 64 ? 63 : ram_mb ? ram_mb - 1 : 0) * 1024;
    word(0x17, extended);
    word(0x30, extended);
    if (ram_mb > 16) word(0x34, (ram_mb - 16) * 16);
    cmos[0x2d] = 0x20;
    cmos[0x38] = cmos[0x3d] = 1;
    uint16_t sum = 0;
    for (int i = 0x10; i <= 0x2d; ++i) sum += cmos[i];
    cmos[0x2e] = uint8_t(sum >> 8);
    cmos[0x2f] = uint8_t(sum);
  }

  static bool supports(uint8_t c) {
    return (c >= 1 && c <= 27) || (c >= 32 && c <= 127);
  }

  bool enqueue(uint8_t c) {
    if (!supports(c) || count == sizeof(queue)) return false;
    queue[(head + count++) % sizeof(queue)] = c;
    ++keys;
    return true;
  }

  // MS-DOS 6.22 polls for startup keys for 37 BIOS ticks. Respond on
  // the first acknowledged timer interrupt after the CONFIG.SYS read.
  // Backspace is harmless on an empty command line. Send it through the
  // same physical keyboard as user input, once and only if the user is idle.
  void timer_irq(bool auto_startup_key) {
    if (boot_file != 3) return;
    if (++config_ticks == 1 && auto_startup_key && !keys)
      startup_key_sent = enqueue('\b');
  }

  template<class System> void drive(System& top) {
    top.bootcfg = 1; // A:
    top.floppy_wp = 3;
    top.ps2_kbclk_in = clk;
    top.ps2_kbdat_in = dat;
    top.ps2_mouseclk_in = top.ps2_mousedat_in = 1;
    top.mgmt_address = 0xf200;
    top.mgmt_write = top.mgmt_read = 0;
    top.mgmt_writedata = 0;
    // The management registers use clk_sys and accept writes during reset.
    if (init < sizeof(cmos)) {
      write(top, 0xf400 + init, cmos[init]);
    } else if (init < init_clocks) {
      const uint16_t device[][2] = {
        {0xf280, 0}, {0xf201, 1}, {0xf202, 80}, {0xf203, 18}, {0xf204, 2880},
        {0xf205, 2}, {0xf200, uint16_t(image != nullptr)}, // insert last
        {0xf006, 0x288}, {0xf106, 0x288} // no master or slave on either IDE bus
      };
      const auto& reg = device[init - sizeof(cmos)];
      write(top, reg[0], reg[1]);
    } else if (!top.reset) {
      if (pos < 512) write(top, 0xf20f, image[sector * 512 + pos]);
      else if (top.fdd_request) top.mgmt_read = 1;
      else if (top.ide0_request) write(top, 0xf005, 0); // clear reset requests
      else if (top.ide1_request) write(top, 0xf105, 0);
    }
  }

  template<class System> void sample(const System& top) {
    if (init < init_clocks) ++init;
    if (top.reset) return;
    // Address F200 is a combinational drive/LBA read. The FDC requests a
    // whole sector and leaves request high until it notices the filled FIFO.
    if (pos < 512) {
      if (++pos == 512) {
        last_lba = sector;
        ++sectors_read;
        if (file[sector] > boot_file) boot_file = file[sector];
      }
    }
    if (!top.fdd_request) {
      servicing = false;
    } else if (!servicing && top.mgmt_address == 0xf200 && !top.mgmt_write) {
      servicing = true;
      sector = top.mgmt_readdata;
      if (top.fdd_request == 1 && image && sector < 2880) pos = 0;
      else ++errors; // no writes, drive B or out-of-range sectors
    }
    keyboard(top.ps2_kbclk_out, top.ps2_kbdat_out);
  }

private:
  const uint8_t* image = nullptr;
  uint8_t cmos[128] = {};
  static constexpr unsigned init_clocks = 128 + 9;
  unsigned init = 0;
  bool servicing = false;
  uint16_t sector = 0, pos = 512;
  uint8_t file[2880] = {};

  template<class System> static void write(System& top, uint16_t addr, uint16_t data) {
    top.mgmt_address = addr;
    top.mgmt_writedata = data;
    top.mgmt_write = 1;
  }

  // Same FAT12 observations as boot_progress.ts for progress and key timing.
  // The disk data sent to the FDC is independent of the filesystem.
  void index_files() {
    constexpr const char* names[] = {
      "IO      SYS", "MSDOS   SYS", "CONFIG  SYS", "COMMAND COM", "AUTOEXECBAT"
    };
    const auto word = [&](unsigned i) -> uint32_t { return image[i] | (image[i+1] << 8); };
    if (word(11) != 512 || image[13] != 1 || word(14) != 1 || image[16] != 2 ||
        word(17) != 224 || word(19) != 2880 || word(22) != 9) return;
    for (unsigned i = 19 * 512; i < 33 * 512 && image[i]; i += 32) {
      if (image[i] == 0xe5 || (image[i+11] & 0x18)) continue;
      uint8_t id = 0;
      for (const char* name : names) {
        ++id;
        if (std::memcmp(image + i, name, 11)) continue;
        uint32_t cluster = word(i+26), bytes = word(i+28) | (word(i+30) << 16);
        while (bytes && cluster >= 2 && cluster < 2849) {
          const uint32_t lba = 31 + cluster;
          if (file[lba]) break; // guard corrupt or circular chains
          file[lba] = id;
          if (bytes <= 512) break;
          const uint32_t pair = word(512 + cluster * 3 / 2);
          cluster = cluster & 1 ? pair >> 4 : pair & 0xfff;
          bytes -= 512;
        }
        break;
      }
    }
  }

  uint8_t queue[2048] = {}, sequence[6] = {}, reply[3] = {};
  unsigned head = 0, count = 0, next = 0, length = 0, response = 0, responses = 0;
  uint32_t half_period = 0, timer = 0;
  uint16_t frame = 0;
  unsigned bits = 0;
  bool clk = true, dat = true, receiving = false, parameter = false;

  // US keyboard, native set 2. Generate physical make/break sequences, letting
  // the board's controller perform translation if the guest has enabled it.
  void expand(uint8_t c) {
    static constexpr char lower[] = "\x1b\b\t\r \x60" "1234567890-=qwertyuiop[]\\asdfghjkl;'zxcvbnm,./";
    static constexpr char upper[] = "\x1b\b\t\r ~!@#$%^&*()_+QWERTYUIOP{}|ASDFGHJKL:\"ZXCVBNM<>?";
    static constexpr uint8_t codes[] = {
      0x76,0x66,0x0d,0x5a,0x29,0x0e,0x16,0x1e,0x26,0x25,0x2e,0x36,0x3d,0x3e,0x46,0x45,0x4e,0x55,
      0x15,0x1d,0x24,0x2d,0x2c,0x35,0x3c,0x43,0x44,0x4d,0x54,0x5b,0x5d,
      0x1c,0x1b,0x23,0x2b,0x34,0x33,0x3b,0x42,0x4b,0x4c,0x52,
      0x1a,0x22,0x21,0x2a,0x32,0x31,0x3a,0x41,0x49,0x4a
    };
    static_assert(sizeof(lower) == sizeof(upper) && sizeof(codes) + 1 == sizeof(lower));
    if (c == 127) c = '\b';
    if (c == '\n') c = '\r';
    uint8_t modifier = 0;
    if (c <= 26 && c != '\b' && c != '\t' && c != '\r') {
      modifier = 0x14;
      c += 'a' - 1;
    }
    const char* key = std::strchr(lower, c);
    uint8_t code;
    if (key) code = codes[key - lower];
    else {
      modifier = 0x12;
      code = codes[std::strchr(upper, c) - upper];
    }
    next = length = 0;
    if (modifier) sequence[length++] = modifier;
    sequence[length++] = code;
    sequence[length++] = 0xf0;
    sequence[length++] = code;
    if (modifier) {
      sequence[length++] = 0xf0;
      sequence[length++] = modifier;
    }
  }

  void command(uint8_t byte) {
    response = 0;
    responses = 1;
    reply[0] = 0xfa;
    if (parameter) parameter = false;
    else if (byte == 0xed || byte == 0xf0 || byte == 0xf3) parameter = true;
    else if (byte == 0xff) reply[responses++] = 0xaa;
    else if (byte == 0xf2) {
      reply[responses++] = 0xab;
      reply[responses++] = 0x83;
    } else if (byte == 0xee) reply[0] = 0xee;
  }

  // Keyboard side of the two separate PS/2 directions exposed by system.v.
  // The keyboard generates the clock for both host commands and scan codes.
  void keyboard(bool host_clk, bool host_dat) {
    if (timer && --timer) return;
    if (!bits) {
      if (!host_clk) return; // 8042 inhibit
      receiving = !host_dat;
      frame = 0;
      if (!receiving) {
        uint8_t byte;
        if (response < responses) byte = reply[response++];
        else {
          if (next == length) {
            if (!count) return;
            expand(queue[head]);
            head = (head + 1) % sizeof(queue);
            --count;
          }
          byte = sequence[next++];
        }
        // Start, eight data bits LSB first, odd parity and stop.
        frame = 0x400 | ((!__builtin_parity(byte)) << 9) | (byte << 1);
        dat = false;
      }
      bits = 11;
    } else if (clk) {
      clk = false;
    } else {
      clk = true;
      --bits;
      if (receiving) {
        if (bits >= 3) frame |= uint16_t(host_dat) << (10 - bits);
        dat = bits != 1; // pull low for the final ACK clock
        if (!bits) command(uint8_t(frame));
      } else {
        frame >>= 1;
        dat = !bits || (frame & 1);
      }
    }
    timer = bits ? half_period : 2 * half_period;
  }
};
