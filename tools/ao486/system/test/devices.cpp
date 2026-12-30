// Host-side checks for the board's external pins. Build with c++ -std=c++17 devices.cpp.
#include "../devices.hpp"
#include <cassert>
#include <vector>

struct Pins {
  uint32_t reset = 1;
  uint32_t mgmt_address = 0, mgmt_writedata = 0, mgmt_read = 0, mgmt_write = 0;
  uint32_t mgmt_readdata = 0, fdd_request = 0, ide0_request = 0, ide1_request = 0;
  uint32_t bootcfg = 0, floppy_wp = 0;
  uint32_t ps2_kbclk_in = 1, ps2_kbdat_in = 1, ps2_kbclk_out = 1, ps2_kbdat_out = 1;
  uint32_t ps2_mouseclk_in = 1, ps2_mousedat_in = 1;
};

int main() {
  std::vector<uint8_t> disk(2880 * 512);
  for (int i = 0; i < 512; ++i) disk[7 * 512 + i] = uint8_t(i);
  Devices dev;
  Pins p;
  dev.reset(disk.data(), 4'000'000);
  auto cycle = [&] { dev.drive(p); dev.sample(p); };
  std::vector<uint16_t> config(65536);
  for (int n = 0; n < 256; ++n) {
    cycle();
    if (p.mgmt_write) config[p.mgmt_address] = p.mgmt_writedata;
  }
  assert(p.bootcfg == 1 && (p.floppy_wp & 1));
  assert(config[0xf200] == 1 && config[0xf280] == 0 && config[0xf201] == 1);
  assert(config[0xf202] == 80 && config[0xf203] == 18);
  assert(config[0xf204] == 2880 && config[0xf205] == 2);
  assert(config[0xf410] == 0x40 && config[0xf412] == 0);
  assert(config[0xf417] == 0 && config[0xf418] == 60);
  assert(config[0xf006] == 0x288 && config[0xf106] == 0x288);
  p.reset = 0;
  p.ide0_request = p.ide1_request = 6;
  cycle();
  assert(p.mgmt_write && p.mgmt_address == 0xf005 && !p.mgmt_writedata);
  p.ide0_request = 0;
  cycle();
  assert(p.mgmt_write && p.mgmt_address == 0xf105 && !p.mgmt_writedata);
  p.ide1_request = 0;
  auto transfer = [&](unsigned lba, unsigned expected) {
    p.fdd_request = 1;
    p.mgmt_readdata = lba;
    unsigned count = 0;
    for (int n = 0; n < 540; ++n) {
      cycle();
      if (p.mgmt_write) {
        assert(p.mgmt_address == 0xf20f && count < expected);
        assert(p.mgmt_writedata == disk[lba * 512 + count]);
        ++count;
      }
    }
    assert(count == expected);
    p.fdd_request = 0;
    cycle();
  };
  transfer(7, 512);
  assert(dev.last_lba == 7 && dev.sectors_read == 1 && !dev.errors && !dev.boot_file);
  transfer(2880, 0);
  transfer(0x8000, 0);
  assert(dev.errors == 2 && dev.sectors_read == 1);

  // The fragmented FAT12 chain 2 -> 5 -> 3 tests both halves of a pair.
  disk[12] = 2; disk[13] = disk[14] = 1; disk[16] = 2;
  disk[17] = 224; disk[19] = 0x40; disk[20] = 11; disk[22] = 9;
  const unsigned root = 19 * 512;
  std::memcpy(disk.data()+root, "IO      SYS", 11);
  disk[root+26] = 2; disk[root+29] = 6;
  disk[512+3] = 5;
  disk[512+7] = 0x30;
  std::memcpy(disk.data()+root+32, "COMMAND COM", 11);
  disk[root+32+26] = 6; disk[root+32+29] = 2;
  dev.reset(disk.data(), 4'000'000);
  p.reset = 1;
  for (int n = 0; n < 256; ++n) cycle();
  p.reset = 0;
  transfer(35, 512);
  assert(dev.boot_file == 0);
  transfer(34, 512);
  assert(dev.boot_file == 1 && !dev.errors);
  transfer(37, 512);
  transfer(36, 512);
  assert(dev.boot_file == 4); // moving to an earlier sector never rolls progress back

  assert(!dev.enqueue(0) && !dev.enqueue(255));
  for (int c = 32; c < 127; ++c) assert(Devices::supports(c));
  assert(dev.enqueue('V') && dev.enqueue('\r') && dev.enqueue(3) && dev.keys == 3);
  p.ps2_kbclk_out = 0;
  for (int n = 0; n < 1000; ++n) { cycle(); assert(p.ps2_kbclk_in == 1); }
  p.ps2_kbclk_out = 1;
  std::vector<uint8_t> scan;
  unsigned bits = 0, frame = 0;
  for (int n = 0; n < 60000; ++n) {
    auto clk = p.ps2_kbclk_in;
    cycle();
    if (clk && !p.ps2_kbclk_in) {
      frame |= p.ps2_kbdat_in << bits;
      if (++bits == 11) {
        assert((frame & 0x401) == 0x400);
        assert(__builtin_parity(frame & 0x3fe));
        scan.push_back(uint8_t(frame >> 1));
        bits = frame = 0;
      }
    }
  }
  const std::vector<uint8_t> expected = {
    0x12, 0x2a, 0xf0, 0x2a, 0xf0, 0x12, // Shift + V
    0x5a, 0xf0, 0x5a,                   // Enter
    0x14, 0x21, 0xf0, 0x21, 0xf0, 0x14  // Ctrl + C
  };
  assert(scan == expected);
  for (int i = 0; i < 2048; ++i) assert(dev.enqueue('x'));
  assert(!dev.enqueue('x'));

  // The DOS shortcut is armed only between CONFIG.SYS and COMMAND.COM.
  // It must never retrigger, race a user key or persist through reset.
  for (int trial = 0; trial < 4; ++trial) {
    dev.reset(disk.data(), 30'000'000);
    assert(!dev.startup_key_sent && !dev.keys && !dev.config_ticks);
    for (uint32_t file : {0, 1, 2, 4, 5}) {
      dev.boot_file = file;
      dev.timer_irq(true);
    }
    assert(!dev.keys && !dev.config_ticks);
    if (trial == 1) assert(dev.enqueue('X'));
    dev.boot_file = 3;
    for (int i = 0; i < 37; ++i) dev.timer_irq(trial != 2);
    assert(dev.config_ticks == 37);
    assert(dev.startup_key_sent == (trial == 0 || trial == 3));
    assert(dev.keys == (trial == 2 ? 0 : 1));
  }
}
