// From tools/ao486/system, BUILD points to build.py's staged RTL.
// verilator --cc --exe --build --top-module device_pins -Wno-WIDTH -Wno-PINMISSING
//   test/device_pins.{sv,cpp} "$BUILD"/rtl/soc/{floppy,ps2,rtc}.v "$BUILD"/rtl/common/{simple_fifo,simple_ram}.v
// obj_dir/Vdevice_pins
#include "Vdevice_pins.h"
#include "../devices.hpp"
#include <cassert>
#include <vector>

int main() {
  std::vector<uint8_t> disk(2880 * 512);
  for (unsigned i = 0; i < disk.size(); ++i) disk[i] = uint8_t(i * 43 ^ (i >> 8) ^ (i >> 14));
  Vdevice_pins p;
  Devices dev;
  p.clock_rate = 30'000'000;
  dev.reset(disk.data(), p.clock_rate);
  auto cycle = [&](unsigned n = 1) {
    while (n--) {
      dev.drive(p);
      p.clk = 0;
      p.eval();
      p.clk = 1;
      p.eval();
      dev.sample(p);
    }
  };
  auto write = [&](uint16_t port, uint8_t data) {
    p.port = port;
    p.data = data;
    p.wr = 1;
    cycle();
    p.wr = 0;
    cycle(3);
  };
  auto read = [&](uint16_t port) {
    p.port = port;
    p.rd = 1;
    cycle();
    uint8_t value = port == 0x71 ? p.rtc_data : port == 0x3f5 ? p.fdc_data : p.key_data;
    p.rd = 0;
    cycle(3);
    return value;
  };
  p.reset = 1;
  cycle(1024);
  p.reset = 0;
  cycle(100);
  auto cmos = [&](uint8_t addr) { write(0x70, addr); return read(0x71); };
  assert(cmos(0x10) == 0x40 && cmos(0x3d) == 1 && cmos(0x18) == 60 && cmos(9) == 0x26);

  // The BIOS waits for the RTC update-in-progress bit to clear before it
  // reads the time. At 30 MHz the first update needs four 800 Hz ticks.
  assert(cmos(0x0a) & 0x80);
  cycle(160000);
  assert(!(cmos(0x0a) & 0x80) && cmos(0) == 1);

  // Read three sectors across a head boundary, then attempt a protected write.
  write(0x3f2, 0x1c);
  for (auto b : {0xe6, 0, 0, 0, 18, 2, 18, 0x1b, 0xff}) write(0x3f5, b);
  unsigned n = 0;
  for (unsigned t = 0; t < 30000 && !p.irq6; ++t) {
    if (p.dma_req) {
      assert(n < 3 * 512 && p.dma_writedata == disk[17 * 512 + n]);
      p.dma_ack = 1;
      p.dma_tc = ++n == 3 * 512;
      cycle();
      p.dma_ack = p.dma_tc = 0;
    }
    cycle();
  }
  assert(p.irq6 && n == 3 * 512 && dev.sectors_read == 3 && dev.last_lba == 19);
  for (int i = 0; i < 7; ++i) read(0x3f5);
  assert(!p.irq6);
  for (auto b : {0xc5, 0, 0, 0, 1, 2, 18, 0x1b, 0xff}) write(0x3f5, b);
  assert(p.irq6 && (read(0x3f5) & 0x40) && (read(0x3f5) & 2));
  assert(!dev.errors && dev.sectors_read == 3);

  // Configure translation as the BIOS does. Check commands in both directions
  // and consume IRQ1 bytes as a PC handler would, inhibiting around each read.
  write(0x64, 0x60);
  write(0x60, 0x65);
  auto expect = [&](uint8_t code) {
    for (unsigned t = 0; t < 100000 && !p.irq1; ++t) cycle();
    assert(p.irq1 && (read(0x64) & 0xc1) == 1 && read(0x60) == code);
  };
  write(0x60, 0xff);
  expect(0xfa);
  expect(0xaa);
  write(0x60, 0xed);
  expect(0xfa);
  write(0x60, 2);
  expect(0xfa);
  for (auto c : {'V', 'e', 'r', '\r'}) assert(dev.enqueue(c));
  for (auto code : {0x2a, 0x2f, 0xaf, 0xaa, 0x12, 0x92, 0x13, 0x93, 0x1c, 0x9c}) {
    expect(code);
    write(0x64, 0xad);
    cycle(1000);
    write(0x64, 0xae);
  }
}
