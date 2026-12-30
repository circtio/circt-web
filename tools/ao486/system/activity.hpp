#pragma once

#include <cstdint>

// Read-only counters survive batched runs, so brief transactions between
// browser snapshots are visible. Differences are taken modulo 2^32.
struct SystemActivity {
  uint32_t cpu_writebacks = 0, cache_requests = 0, iobus_accesses = 0;
  uint32_t vga_reads = 0, pit_irq_edges = 0, rtc_irq_edges = 0;
  uint32_t dma_io = 0, floppy_io = 0, ide0_io = 0, ide1_io = 0;
  uint32_t joystick_io = 0, pit_io = 0, ps2_io = 0, rtc_io = 0;
  uint32_t sound_io = 0, uart1_io = 0, uart2_io = 0, mpu_io = 0;
  uint32_t vga_io = 0, pic_io = 0;

  // Each 8259 supplies three IRQ bits below its programmable vector base.
  static unsigned irq(uint8_t vector, bool slave) {
    return (vector & 7) + (slave ? 8 : 0);
  }

  // Sample the settled inputs to the rising system clock edge. During reset
  // remember IRQ levels so a line already high is not counted as a new edge.
  template<class Root> void sample(const Root& root, bool reset) {
#define TAP(net) root.system__DOT__##net
    if (!reset) {
      pit_irq_edges += TAP(irq_0) && !pit_high;
      rtc_irq_edges += TAP(irq_8) && !rtc_high;
    }
    pit_high = TAP(irq_0);
    rtc_high = TAP(irq_8);
    if (reset) return;

    // wr_finished includes repeated string iterations. This is pipeline
    // activity, not an architectural count of retired x86 instructions.
    cpu_writebacks += TAP(ao486__DOT__pipeline_inst__DOT__write_inst__DOT__wr_finished);
    cache_requests += (TAP(mem_read) || TAP(mem_write)) && !TAP(mem_waitrequest);
    // L2 holds VGA_RD for two clocks per byte, including across bursts.
    // Use the VGA controller's own accepted strobe.
    vga_reads += TAP(vga__DOT__mem_read_valid);

    // Chip selects can stay high between transfers. Count only bus strobes,
    // never IDE wait extensions. Some ports select multiple chips (e.g. 61h).
    if (!TAP(iobus_read) && !TAP(iobus_write)) return;
    ++iobus_accesses;
    dma_io += TAP(dma_master_cs) || TAP(dma_slave_cs) || TAP(dma_page_cs);
    floppy_io += TAP(floppy0_cs);
    ide0_io += TAP(ide0_cs);
    ide1_io += TAP(ide1_cs);
    joystick_io += TAP(joy_cs);
    pit_io += TAP(pit_cs);
    ps2_io += TAP(ps2_io_cs) || TAP(ps2_ctl_cs);
    rtc_io += TAP(rtc_cs);
    sound_io += TAP(sb_cs) || TAP(fm_cs);
    uart1_io += TAP(uart1_cs);
    uart2_io += TAP(uart2_cs);
    mpu_io += TAP(mpu_cs);
    vga_io += TAP(vga_b_cs) || TAP(vga_c_cs) || TAP(vga_d_cs);
    pic_io += TAP(pic_master_cs) || TAP(pic_slave_cs);
#undef TAP
  }

 private:
  bool pit_high = false, rtc_high = false;
};
