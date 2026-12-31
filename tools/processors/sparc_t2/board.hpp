// Sun's FPGA T2 core and two big-endian Wishbone RAM banks.
#include "Vt2.h"

struct Board : Samples {
    static constexpr unsigned variants = 3, limit = 30000, quantum = 64;
    Vt2 d;
    std::array<uint64_t, 1024> memory{};

    Board(VerilatedContext& context, unsigned variant) : d(&context) {
        constexpr uint8_t masks[] = {0x03, 0x11, 0xff};
        d.enabled = enabled = masks[variant];
        memory.fill(0x0100000001000000ULL); // two SPARC nops
        std::copy(std::begin(t2), std::end(t2), memory.begin() + 4);
        memory[0x1000 / 8] = 0;
    }

    uint8_t read(uint32_t addr) const {
        return addr / 8 < memory.size() ? memory[addr / 8] >> (8 * (7 - (addr & 7))) : 0;
    }

    void bus(unsigned bank, bool request, bool write, uint64_t raw,
             uint8_t select, uint64_t data, unsigned tid, CData& ack, QData& reply) {
        if (!request || ack) {
            ack = 0;
            return;
        }
        const uint64_t addr = raw & ((1ULL << 40) - 1);
        if ((addr & 7) || ((addr >> 6) & 1) != bank || addr / 8 >= memory.size() ||
            select != 0xff || tid >= 8) return finish(false);
        ++requests;
        wb_address = addr;
        wb_write = write;
        wb_strand = tid;
        auto& word = memory[addr / 8];
        if (write) {
            const unsigned bit = 1u << tid;
            const unsigned expected = bit | (128u >> tid);
            const bool second = drawn & bit;
            if (!(enabled & bit) || (inverted & bit) || addr != 0x1000 + 8 * tid + 64 * second ||
                data != (second ? expected ^ 255 : expected)) return finish(false);
            (second ? inverted : drawn) |= bit;
            auto& rows = second ? (tid < 4 ? inverse_lo : inverse_hi) : (tid < 4 ? rows_lo : rows_hi);
            rows |= uint32_t(data) << (8 * (tid & 3));
            word = data;
            ++stores;
        }
        reply = word;
        ack = 1;
    }

    bool step() {
        d.gclk = 0;
        d.cluster_arst_l = cycles >= 240;
        d.tcu_aclk = cycles < 240;
        d.eval();
        if (d.wbm_strobe_o8 && d.wbm_cycle_o8) finish(false);
        bus(0, d.wbm_cycle_o0 && d.wbm_strobe_o0, d.wbm_we_o0, d.wbm_addr_o0,
            d.wbm_sel_o0, d.wbm_data_o0, d.tag0, d.wbm_ack_i0, d.wbm_data_i0);
        bus(1, d.wbm_cycle_o1 && d.wbm_strobe_o1, d.wbm_we_o1, d.wbm_addr_o1,
            d.wbm_sel_o1, d.wbm_data_o1, d.tag1, d.wbm_ack_i1, d.wbm_data_i1);
        d.eval();
        pick = d.picked;
        picked |= pick;
        if ((pick & 15) && (pick >> 4)) ++dual_picks;
        uint32_t* counts[] = {&pick0, &pick1, &pick2, &pick3, &pick4, &pick5, &pick6, &pick7};
        for (unsigned i = 0; i < 8; ++i) *counts[i] += (pick >> i) & 1;
        d.gclk = 1;
        d.eval();
        running = d.spc_core_running_status;
        if (!status && inverted == enabled && picked == enabled && running == enabled)
            finish(drawn == enabled);
        return true;
    }
};
