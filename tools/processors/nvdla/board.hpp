// nv_small and the same register program and AXI memory as native replay.
#include "VNV_nvdla.h"
#include "guest/accelerator.hpp"
#include <emscripten/emscripten.h>

// One buffer per worker's Wasm instance. Only a custom reset snapshots
// these raw 28 x 28 grayscale pixels. There is no label or score input.
extern "C" EMSCRIPTEN_KEEPALIVE uint8_t* nvdla_input() {
    static uint8_t image[nvdla::mnist::area];
    return image;
}

constexpr unsigned test_indices[] = {
#include "guest/mnist/indices.inc"
};

struct Board : Samples {
    static constexpr unsigned first_digit = 3, custom = first_digit + nvdla::mnist::classes;
    static constexpr unsigned variants = custom + 1, limit = nvdla::Accelerator::limit, quantum = 256;
    VNV_nvdla d;
    nvdla::Accelerator host;

    Board(VerilatedContext& context, unsigned variant) : d(&context),
        host(std::min(variant, first_digit), variant >= first_digit ? variant - first_digit : 0,
             variant == custom ? nvdla_input() : nullptr) {
        filter = host.filter;
        sample_index = host.classifier && variant != custom ? test_indices[host.seed] : 0xffff;
        digit = 15;
        csb_total = nvdla::instructions;
        if (host.classifier)
            csb_total += (nvdla::mnist::count - 1) * (nvdla::instructions + host.prefix);
    }

    uint8_t read(uint32_t address) const {
        return address < host.memory.size() ? host.memory[address] : 0;
    }

    bool step() {
        host.tick(d, [](unsigned, char, unsigned, unsigned, uint64_t) {});
        flushed = host.flushed;
        csb_writes = host.pc;
        if (host.stage) csb_writes += host.stage * host.length() - host.prefix;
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
        if (host.classifier) {
            layers_done = host.stage + unsigned(host.irq);
            if (host.irq && !failure) digit = nvdla::mnist::predict(host.memory.data());
        }
        if (failure || irq) finish(irq && !failure);
        return true;
    }
};
