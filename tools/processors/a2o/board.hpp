// Single-thread A2O with the LiteX bridge and one wait cycle per word.
#include "Va2owb.h"

struct Board : Samples {
    static constexpr unsigned variants = 2, limit = 5000, quantum = 128;
    Va2owb d;
    std::array<uint32_t, 4096> words{};
    bool pending = false, reloaded = false;
    unsigned requested = 0;

    Board(VerilatedContext& context, unsigned variant) : d(&context) {
        d.clk = d.cfg_wr = d.cfg_dat = d.wb_ack = d.wb_datr = 0;
        d.timerInterrupt = d.externalInterrupt = d.softwareInterrupt = d.externalInterruptS = 0;
        words.fill(0x60000000); // POWER nop
        chains = variant ? 4 : 1;
        const auto& image = variant ? a2o_split : a2o_serial;
        std::copy(std::begin(image), std::end(image), words.begin());
    }

    uint8_t read(uint32_t addr) const {
        return addr / 4 < words.size() ? words[addr / 4] >> (8 * (3 - (addr & 3))) : 0;
    }

    void complete(uint32_t cp2, unsigned lane) {
        // CP2 is {valid, IFAR[19:0], ITAG[6:0]}. The four loop multiplies
        // at 0x40..0x4c are distinct from the three reduction multiplies.
        if (!(cp2 >> 27)) return;
        ++completions;
        completion_mask |= 1u << lane;
        pc = ((cp2 >> 7) & 0xfffff) << 2;
        itag = cp2 & 127;
        if (pc < 0x40 || pc > 0x4c) return;
        if (pc != 0x40 + 4 * (multiplies & 3)) return finish(false);
        switch (multiplies++ & 3) {
            case 0: mul0 = cycles; mul1 = mul2 = mul3 = 0; break;
            case 1: mul1 = cycles; break;
            case 2: mul2 = cycles; break;
            case 3: mul3 = cycles; span = mul3 - mul0; ++groups; break;
        }
    }

    void bus() {
        d.wb_ack = 0;
        if (!pending) {
            pending = d.wb_cyc && d.wb_stb;
            requested = d.wb_adr;
            return;
        }
        const uint32_t addr = d.wb_adr;
        if (!d.wb_cyc || !d.wb_stb || addr != requested || (addr & 3) || addr / 4 >= words.size())
            return finish(false);
        if (d.wb_we) {
            if (d.wb_sel != 15 || addr != 0x1000 + 64 * stores) return finish(false);
            (stores ? check : result) = words[addr / 4] = d.wb_datw;
            ++stores;
        } else if (addr == 0x1000 && stores == 1) {
            reloaded = true;
        }
        ++requests;
        wb_address = addr;
        wb_write = d.wb_we;
        wb_data = d.wb_datr = words[addr / 4];
        d.wb_ack = 1;
        pending = false;
    }

    bool step() {
        d.rst = cycles <= 10;
        d.clk = 1;
        d.eval();
        completion_mask = 0;
        complete(d.completion0, 0);
        complete(d.completion1, 1);
        if (completion_mask == 3) ++paired;
        if (stores == 2) {
            if (!status) finish(groups == 16 && multiplies == 64 && reloaded &&
                                result == 0x797ebd01 && check == result + 1);
            return true;
        }
        bus();
        d.clk = 0;
        d.eval();
        return true;
    }
};
