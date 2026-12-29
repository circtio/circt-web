// Browser extensions to the workspace's generated W1 standard ABI.
// The simulator, RAM, pending Wishbone requests and observations belong
// to a single context, even when a worker creates a replacement machine.
#include <cstdint>
#include "layout.hpp"

struct WebSamples {
  std::uint32_t input_base = 0;
  std::uint32_t input_reads = 0;
  std::uint32_t mailbox_writes = 0;
  std::uint32_t wb_count = 0;
  std::uint64_t wb_addr = 0;
  std::uint64_t wb_data = 0;
  unsigned wb_sel = 0;
  bool wb_cpu = false;
  bool wb_we = false;

  // Observe only the accepted transfer, before the rising edge can
  // select a new requester. Record zero-valued stores as writes too.
  template <typename Response>
  void acknowledge(const Response& transfer, bool cpu) {
    wb_count++;
    wb_cpu = cpu;
    wb_addr = transfer.addr;
    wb_we = transfer.write;
    wb_sel = transfer.sel;
    wb_data = wb_we ? transfer.data : transfer.read_data;
    if (transfer.unmapped || (wb_addr & 7)) return;
    if (wb_we && wb_addr >= mailbox_base && wb_addr < mailbox_base + mailbox_bytes)
      mailbox_writes |= 1u << ((wb_addr - mailbox_base) / 8);
    if (!wb_we && input_base && wb_addr >= input_base && wb_addr < input_base + 64ULL)
      input_reads |= 1u << ((wb_addr - input_base) / 8);
  }
};

// Includes the native Wishbone cycle, memory map, reset and signal ABI.
#include "std_abi_wrapper_s1_top.cpp"

extern "C" {
int sparc64_load(SimContext* ctx, const std::uint8_t* boot, unsigned boot_size,
                 const std::uint8_t* program, unsigned size, unsigned inputs) {
  if (!ctx || !boot || !program || boot_size != 64 || !size) return 0;
  if (inputs && ((inputs & 7) || inputs < program_base || inputs + 64ULL > program_base + size))
    return 0;

  sim_reset(ctx);
  ctx->flash.clear();
  ctx->dram.clear();
  ctx->web.input_base = inputs;
  // runner_mem's offset is 32 bits on WASM. Place both high ROM aliases
  // at their full 64-bit addresses before the first clock.
  for (unsigned i = 0; i < boot_size; ++i) {
    ctx->flash[kFlashBootBase + i] = boot[i];
    ctx->flash[power_on_prom + i] = boot[i];
    ctx->dram[i] = boot[i];
    ctx->dram[boot_alias + i] = boot[i];
  }
  ctx->protected_dram_limit = boot_size;
  for (unsigned i = 0; i < size; ++i) ctx->dram[program_base + i] = program[i];
  return 1;
}

unsigned sparc64_run(SimContext* ctx, unsigned count) {
  if (!ctx) return 0;
  // Mode 2 stops inside the batch when the guest posts completion.
  const unsigned elapsed = run_batch(ctx, count, 2);
  // Web clients use sampled pins. Release acknowledged records between
  // batches so a stalled guest cannot accumulate an unbounded trace.
  ctx->trace.clear();
  return elapsed;
}
}
