#pragma once

#include <array>
#include <cstdint>
#include <cstring>
#include <memory>
#include <vector>

#include "Vsystem.h"
#include "Vsystem___024root.h"
#include "activity.hpp"
#include "devices.hpp"

// These taps never drive the design. The only connections to the machine
// are system.v's external pins. Both targets use the same clock and bus loop.
#define BOARD_NET(net) top->rootp->system__DOT__##net

class Board {
 public:
  static constexpr uint32_t hz = 30000000;
  static constexpr uint32_t ram_size = 16 * 1024 * 1024;
  static constexpr uint32_t bios_size = 65536, vga_size = 32768, disk_size = 1474560;
  static constexpr uint32_t reset_cycles = 1024;
  static constexpr unsigned columns = 80, rows = 25;
  using Screen = std::array<uint8_t, columns * rows * 2 + 2>;

  std::unique_ptr<Vsystem> top;
  Devices devices;
  SystemActivity activity;
  uint64_t cycles = 0;
  uint32_t ddram_reads = 0, ddram_writes = 0, dma_bytes = 0, irq_count = 0;
  uint32_t irq6_count = 0, irq1_count = 0;
  uint32_t frames = 0, vga_writes = 0, speaker_toggles = 0;
  uint8_t bios_post_code = 0;
  bool auto_startup_key = true;

  ~Board() { if (top) top->final(); }

  void mount(const uint8_t* boot0, const uint8_t* boot1, const uint8_t* floppy) {
    bios.assign(boot0, boot0 + bios_size);
    vgafw.assign(boot1, boot1 + vga_size);
    disk.assign(floppy, floppy + disk_size);
    reset();
  }

  void reset() {
    ram.assign(ram_size, 0);
    if (!bios.empty()) {
      std::memcpy(ram.data() + 0xf0000, bios.data(), bios_size);
      std::memcpy(ram.data() + 0xc0000, vgafw.data(), vga_size);
    }
    devices.reset(disk.empty() ? nullptr : disk.data(), hz, ram_size >> 20);
    activity = {};
    cycles = 0;
    ddram_reads = ddram_writes = dma_bytes = irq_count = irq6_count = irq1_count = 0;
    frames = vga_writes = speaker_toggles = bios_post_code = 0;
    beat = remaining = uart = mpu = audio = 0;
    if (top) top->final();
    top = std::make_unique<Vsystem>();
    top->clock_rate = top->clock_rate_vga = hz;
    top->uart1_rx = top->uart2_rx = top->mpu_rx = 1;
    top->uart1_cts_n = top->uart1_dcd_n = top->uart1_dsr_n = 1;
    top->uart2_cts_n = top->uart2_dcd_n = top->uart2_dsr_n = 1;
    top->joystick_dis = 3;
    top->reset = 1;
    devices.drive(*top);
    top->eval();
  }

  // An editor image is a cold-boot payload. After the first edge, writes
  // must go through the design so they remain coherent with its L2 cache.
  bool load_program(uint32_t address, const uint8_t* bytes, uint32_t size) {
    if (cycles || !bytes || !size || address < 0x20000 || address >= 0x30000
        || size > 0x30000 - address) return false;
    std::memcpy(ram.data() + address, bytes, size);
    return true;
  }

  // The native benchmark does not need the browser's activity counters.
  template<bool observe = false> void run(uint32_t ticks) {
    auto& t = *top;
    for (; ticks; --ticks) {
      t.reset = cycles < reset_cycles;
      devices.drive(t);
      t.DDRAM_DOUT_READY = remaining != 0;
      if (remaining) {
        t.DDRAM_DOUT = load(beat);
        beat += 8;
        --remaining;
      }
      clocks(0);
      t.eval();
      if constexpr (observe) activity.sample(*t.rootp, t.reset);
      // The cache uses 64-bit word addresses. Accept the command on this
      // edge, then return one beat per clock starting on the next edge.
      if (t.DDRAM_RD) {
        beat = t.DDRAM_ADDR * 8;
        remaining = t.DDRAM_BURSTCNT;
        ++ddram_reads;
      }
      if (t.DDRAM_WE) {
        store(t.DDRAM_ADDR * 8, t.DDRAM_DIN, t.DDRAM_BE);
        ++ddram_writes;
      }
      if (BOARD_NET(dma_write) && !BOARD_NET(dma_waitrequest))
        dma_bytes += 1 + BOARD_NET(dma_16bit);
      if (BOARD_NET(interrupt_done)) {
        ++irq_count;
        const unsigned irq = SystemActivity::irq(BOARD_NET(interrupt_vector), BOARD_NET(pic__DOT__sla_select));
        if (irq == 0) devices.timer_irq(auto_startup_key);
        irq1_count += irq == 1;
        irq6_count += irq == 6;
      }
      if (BOARD_NET(iobus_write) && BOARD_NET(iobus_address) == 0x80)
        bios_post_code = BOARD_NET(iobus_writedata);
      vga_writes += BOARD_NET(vga_write);
      const bool vsync = t.video_vsync, speaker = t.speaker_out;
      clocks(1);
      t.eval();
      devices.sample(t);
      frames += !vsync && t.video_vsync;
      speaker_toggles += speaker != t.speaker_out;
      ++cycles;
    }
  }

  uint32_t pc() const {
    const uint64_t cs = BOARD_NET(cpu_trace_cs_cache);
    return uint32_t(((cs >> 16) & 0xffffff) | ((cs >> 32) & 0xff000000))
           + BOARD_NET(cpu_trace_wr_eip);
  }

  // Mode 03h uses odd/even addressing. The text and attributes are in the
  // actual VGA planes, not a mirror of CPU writes (which would miss scrolls).
  const Screen& screen() {
    const uint32_t start = BOARD_NET(vga__DOT__crtc_address_start);
    for (unsigned i = 0; i < columns * rows; ++i) {
      const uint16_t addr = (start + i) * 2;
      text[i * 2] = BOARD_NET(vga__DOT__plane_ram_0__DOT__mem)[addr];
      text[i * 2 + 1] = BOARD_NET(vga__DOT__plane_ram_1__DOT__mem)[addr];
    }
    const uint16_t cursor = BOARD_NET(vga__DOT__crtc_address_cursor) - start;
    const bool visible = !BOARD_NET(vga__DOT__crtc_cursor_off) && cursor < columns * rows;
    text[text.size() - 2] = visible ? cursor % columns : 255;
    text[text.size() - 1] = visible ? cursor / columns : 255;
    return text;
  }

  uint32_t read(uint32_t address, uint8_t* output, uint32_t size) const {
    if (address >= ram_size) return 0;
    if (size > ram_size - address) size = ram_size - address;
    std::memcpy(output, ram.data() + address, size);
    for (uint32_t a = address < 0xb8000 ? 0xb8000 : address;
         a < address + size && a < 0xc0000; ++a) {
      unsigned off = (a - 0xb8000) & ~1u;
      output[a - address] = (a & 1) ? BOARD_NET(vga__DOT__plane_ram_1__DOT__mem)[off]
                                    : BOARD_NET(vga__DOT__plane_ram_0__DOT__mem)[off];
    }
    return size;
  }

 private:
  std::vector<uint8_t> ram, bios, vgafw, disk;
  Screen text{};
  uint32_t beat = 0, remaining = 0, uart = 0, mpu = 0, audio = 0;

  static bool clock_pin(uint32_t& phase, uint32_t frequency) {
    phase += frequency;
    if (phase >= 2 * hz) phase -= 2 * hz;
    return phase >= hz;
  }

  void clocks(bool high) {
    top->clk_sys = top->clk_vga = high;
    top->clk_uart1 = top->clk_uart2 = clock_pin(uart, 1843200);
    top->clk_mpu = clock_pin(mpu, 3000000);
    top->clk_audio = clock_pin(audio, 24576000);
  }

  uint64_t load(uint32_t address) const {
    uint64_t data = 0;
    if (address < ram_size)
      for (unsigned i = 0; i != 8; ++i) data |= uint64_t(ram[address + i]) << (8 * i);
    return data;
  }

  void store(uint32_t address, uint64_t data, uint8_t mask) {
    if (address < ram_size)
      for (unsigned i = 0; i != 8; ++i)
        if (mask & (1 << i)) ram[address + i] = data >> (i * 8);
  }
};
