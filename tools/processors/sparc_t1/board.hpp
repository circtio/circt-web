// Full eight-core chip8 system. Advance one board event at a time. Only
// settled, post-reset CMP clock samples count toward the diagnostic time.
#include "VT1.h"
#include "readback.hpp"

struct Board : Samples {
    static constexpr unsigned variants = 1, limit = 3000000, quantum = 64;
    static constexpr uint64_t never = ~uint64_t(0);
    VerilatedContext& context;
    VT1 d;
    sparc_t1::physical::Board pads;
    sparc_t1::physical::BootMemory dram;
    sparc_t1::physical::Program program;
    sparc_t1::l2::Watch watch;
    chip8::Results bytes{};
    std::array<uint32_t, 32> progress{};
    uint64_t sample_at = never, last_clock = 0;
    uint32_t complete = 0, last = 0;
    bool clock = false;

    sparc_t1::physical::Program load_program() {
        std::istringstream stream(program_text);
        return {pads, dram, stream};
    }

    Board(VerilatedContext& ctx, unsigned) : context(ctx), d(&ctx), program(load_program()) {
        pads.initialize(d);
        d.fast_boot = 1;
        settle(d, pads, dram, 0);
        std::istringstream stream(load_text);
        watch = sparc_t1::l2::preload(d, stream, "chip8");
        clock = d.physical_cmp_clock;
    }

    // The memory pane is a compact readback window for the two 64-byte
    // lines followed by the barrier. The physical addresses exceed 32 bits.
    uint8_t read(uint32_t addr) const { return checked && addr < bytes.size() ? bytes[addr] : 0; }

    void observe(unsigned strand, uint64_t pc, uint64_t pa) {
        const uint32_t bit = 1u << strand;
        ++retired;
        last_strand = strand;
        pc_lo = pc;
        pc_hi = pc >> 32;
        pa_lo = pa;
        pa_hi = pa >> 32;
        progress[strand] = last = cycles + 1;
        if (program.bad.count(pa) || program.unsupported.count(pa)) return finish(false);
        if (pc == 0x40020 && pa == pc) started |= bit;
        if (pc == 0x40364 && pa == pc) arrived |= bit;
        if (pc == 0x40378 && pa == pc) {
            if (arrived != program.mask) return finish(false);
            left |= bit;
        }
        // The W-stage PC occurs on the initial DTLB fault too. Require
        // the translated physical address when counting loop stores.
        if (pc == 0x20000334 && pa == pc) faults |= bit;
        if (pc == 0x20000334 && pa == 0x1130000334ULL) {
            if (!(left & faults & bit) || (store4 & bit)) return finish(false);
            if (!(store1 & bit)) store1 |= bit;
            else if (!(store2 & bit)) store2 |= bit;
            else if (!(store3 & bit)) store3 |= bit;
            else store4 |= bit;
            ++stores;
        }
        if (program.good.count(pa)) {
            if (!(store4 & bit) || pc != 0x122000 || pa != 0x1000122000ULL) return finish(false);
            good |= bit;
        }
    }

    void sample() {
        using sparc_t1::physical::field;
        if (d.dram_write) return finish(false);
        dram_reads += __builtin_popcount(d.dram_read);
        for (unsigned core = 0; core < 8; ++core) {
            if (!(d.retire_valid >> core & 1)) continue;
            const auto strand = core * 4 + ((d.retire_strand >> (2 * core)) & 3);
            observe(strand, field(d.retire_pc, core * 48, 48), field(d.retire_pa, core * 40, 40));
            if (status) return;
        }
        const unsigned now = cycles + 1;
        if (!complete && good == program.mask) complete = now;
        // Match the native driver. Permit outstanding writes to drain,
        // then resolve the current valid L2 owners and check data and ECC.
        if (complete && now - complete == 128) {
            if (!dram.reads() || !chip8::readback(watch, bytes)) return finish(false);
            checked = bytes.size();
            barrier = bytes.back();
            return finish(started == program.mask && stores == 128);
        }
        if (now >= program.max_cycle || now - last >= program.stall_limit) status = 3;
        for (unsigned i = 0; i < progress.size(); ++i)
            if (progress[i] && !(good >> i & 1) && now - progress[i] >= program.stall_limit) status = 3;
    }

    bool step() {
        const auto now = std::min(pads.next_time(), sample_at);
        if (now <= context.time() || now == never) {
            finish(false);
            return false;
        }
        ++pad_events;
        context.time(now);
        settle(d, pads, dram, now);
        ready = pads.ready();
        if (d.physical_cmp_clock && !clock && ready) {
            sample_at = now + 11;
            last_clock = now;
        }
        clock = d.physical_cmp_clock;
        if (now == sample_at) {
            sample_at = never;
            sample();
            return true;
        }
        if (now - last_clock > 50000000) status = 3;
        return false;
    }
};
