// Included after the workspace's HdlModel and hdl_abi.hpp. JS owns the PC
// peripherals and samples the pins between clock phases, as the Ruby host does.
extern "C" {
void *sim_wasm_alloc(size_t n) { return std::malloc(n); }
void sim_wasm_dealloc(void *p, size_t) { std::free(p); }

// Number transports every 32-bit data word plus the -1 idle sentinel exactly.
unsigned ao486_low(Model *m, int reset, int irq, double memory, double io, int ack) {
  return sim_cycle_low(m, reset, irq, static_cast<int64_t>(memory), static_cast<int64_t>(io), ack);
}

unsigned ao486_high(Model *m) {
  m->dut->clk = 1;
  m->eval();
  return m->dut->avm_write;
}

unsigned ao486_read(Model *m, unsigned idx) { return m->read(idx); }
}
