// nv_small and the same register program and AXI memory as native replay.
#include "VNV_nvdla.h"
#include "guest/accelerator.hpp"

struct Board : Samples {
    static constexpr unsigned variants = 3, limit = nvdla::Accelerator::limit, quantum = 128;
    VNV_nvdla d;
    nvdla::Accelerator host;

    Board(VerilatedContext& context, unsigned variant) : d(&context), host(variant, 0) {
        filter = variant;
        csb_total = nvdla::instructions;
    }

    uint8_t read(uint32_t address) const {
        return address < host.memory.size() ? host.memory[address] : 0;
    }

    bool step() {
        host.tick(d, [](unsigned, char, unsigned, unsigned, uint64_t) {});
        flushed = host.flushed;
        csb_writes = host.pc;
        last_csb = host.last_csb;
        started = host.started;
        last_read = host.last_read;
        last_write = host.last_write;
        reads = host.reads;
        writes = host.writes;
        coverage_lo = uint32_t(host.coverage);
        coverage_hi = uint32_t(host.coverage >> 32);
        checked = host.checked;
        irq = host.irq;
        failure = host.failure;
        if (failure || irq) finish(irq && !failure);
        return true;
    }
};
