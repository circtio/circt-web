// Host-side checks for the board's external pins. Build with c++ -std=c++17 devices.cpp.
#include "../devices.hpp"
#include "../activity.hpp"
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

// Only the read-only wires sampled by the activity counters are needed.
struct Taps {
#define TAP(name) bool system__DOT__##name = false
  TAP(ao486__DOT__pipeline_inst__DOT__write_inst__DOT__wr_finished);
  TAP(mem_read); TAP(mem_write); TAP(mem_waitrequest); TAP(vga__DOT__mem_read_valid);
  TAP(irq_0); TAP(irq_8); TAP(iobus_read); TAP(iobus_write);
  TAP(dma_master_cs); TAP(dma_slave_cs); TAP(dma_page_cs);
  TAP(floppy0_cs); TAP(ide0_cs); TAP(ide1_cs); TAP(joy_cs);
  TAP(pit_cs); TAP(ps2_io_cs); TAP(ps2_ctl_cs); TAP(rtc_cs);
  TAP(sb_cs); TAP(fm_cs); TAP(uart1_cs); TAP(uart2_cs); TAP(mpu_cs);
  TAP(vga_b_cs); TAP(vga_c_cs); TAP(vga_d_cs); TAP(pic_master_cs); TAP(pic_slave_cs);
#undef TAP
};

static void test_activity() {
  // The BIOS can remap the interrupt vectors. Distinguish the cascade
  // from master IRQs sharing the same low bits.
  assert(SystemActivity::irq(0x09, false) == 1);
  assert(SystemActivity::irq(0x21, false) == 1);
  assert(SystemActivity::irq(0x26, false) == 6);
  assert(SystemActivity::irq(0x28, true) == 8);
  assert(SystemActivity::irq(0x29, true) == 9);
  assert(SystemActivity::irq(0x2e, true) == 14);
  SystemActivity events;
  Taps taps;
  auto tick = [&] { events.sample(taps, false); };
  taps.system__DOT__irq_0 = true;
  taps.system__DOT__mem_read = true;
  taps.system__DOT__vga__DOT__mem_read_valid = true;
  taps.system__DOT__ao486__DOT__pipeline_inst__DOT__write_inst__DOT__wr_finished = true;
  events.sample(taps, true);
  assert(!events.cache_requests && !events.vga_reads && !events.cpu_writebacks);
  tick();
  assert(events.cache_requests == 1 && events.vga_reads == 1 && events.cpu_writebacks == 1);
  assert(!events.pit_irq_edges); // level held since reset
  taps = {};
  taps.system__DOT__mem_write = taps.system__DOT__mem_waitrequest = true;
  tick();
  assert(events.cache_requests == 1);
  taps.system__DOT__mem_waitrequest = false;
  taps.system__DOT__irq_0 = taps.system__DOT__irq_8 = true;
  tick();
  taps.system__DOT__mem_write = false;
  tick();
  assert(events.cache_requests == 2 && events.cpu_writebacks == 1);
  assert(events.pit_irq_edges == 1 && events.rtc_irq_edges == 1);

  // Check both directions and each actual chip select, including banks.
  auto access = [&](bool& select, uint32_t& count) {
    const auto before = count, total = events.iobus_accesses;
    select = true;
    tick();
    assert(count == before && events.iobus_accesses == total);
    taps.system__DOT__iobus_read = true;
    tick();
    taps.system__DOT__iobus_read = false;
    taps.system__DOT__iobus_write = true;
    tick();
    taps.system__DOT__iobus_write = select = false;
    assert(count == before + 2 && events.iobus_accesses == total + 2);
  };
#define PORT(select, device) access(taps.system__DOT__##select##_cs, events.device##_io)
  PORT(dma_master, dma); PORT(dma_slave, dma); PORT(dma_page, dma);
  PORT(floppy0, floppy); PORT(ide0, ide0); PORT(ide1, ide1); PORT(joy, joystick);
  PORT(pit, pit); PORT(ps2_io, ps2); PORT(ps2_ctl, ps2); PORT(rtc, rtc);
  PORT(sb, sound); PORT(fm, sound); PORT(uart1, uart1); PORT(uart2, uart2); PORT(mpu, mpu);
  PORT(vga_b, vga); PORT(vga_c, vga); PORT(vga_d, vga);
  PORT(pic_master, pic); PORT(pic_slave, pic);
#undef PORT
  assert(events.iobus_accesses == 42 && events.dma_io == 6 && events.uart2_io == 2);
  events = {};
  assert(!events.iobus_accesses && !events.cache_requests && !events.pit_irq_edges);
  taps.system__DOT__iobus_read = true;
  taps.system__DOT__pit_cs = taps.system__DOT__ps2_io_cs = true;
  tick(); // port 0x61 selects both chips in system.v
  assert(events.pit_io == 1 && events.ps2_io == 1 && events.iobus_accesses == 1);
}

int main() {
  test_activity();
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
