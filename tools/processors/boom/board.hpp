// TileLink manager for a single SmallBoomV3Config tile. Accept one A
// request at a time, respond on D one cycle later and wait for GrantAck.
#include "VBoomBoard.h"

struct Board : Samples {
    static constexpr unsigned variants = 3, limit = 10000, quantum = 512;
    static constexpr uint32_t rom = 0x10000, ram = 0x80000000, mailbox = 0x10020000;
    VBoomBoard d;
    unsigned remaining = 0, opcode = 0, size = 0, source = 0;
    uint32_t address = 0;
    bool grant = false;

    Board(VerilatedContext& context, unsigned variant) : d(&context) {
        constexpr uint32_t inputs[] = {0x55555555, 0x0000ffff, 0x96a53cc3};
        pattern = inputs[variant];
    }

    uint32_t word(uint32_t addr) const {
        if (addr >= rom && addr < rom + 65536)
            return addr - rom < sizeof(boom) ? boom[(addr - rom) / 4] : 0x13;
        if (addr == ram) return pattern;
        if (addr == mailbox) return result;
        if (addr == mailbox + 4) return check;
        return 0;
    }

    uint8_t read(uint32_t addr) const {
        return word(addr & ~3u) >> (8 * (addr & 3));
    }

    void drive() {
        d.a_ready = !remaining && !grant;
        d.d_valid = remaining != 0;
        d.d_size = size;
        d.d_source = source;
        d.d_param = 0;
        d.d_opcode = opcode;
        d.d_data = 0;
        if (remaining && (opcode == 1 || opcode == 5)) {
            if (!(address >= rom && address < rom + 65536) && !(address >= ram && address < ram + 64))
                return finish(false);
            d.d_data = word(address) | (uint64_t(word(address + 4)) << 32);
        }
    }

    void transfer() {
        if (d.c_valid) return finish(false);
        if (d.e_valid) {
            if (!grant || d.e_sink) return finish(false);
            grant = false;
        }
        if (d.d_valid && d.d_ready) {
            address += 8;
            if (!--remaining && (opcode == 4 || opcode == 5)) grant = true;
        }
        if (!d.a_valid || !d.a_ready) return;
        ++requests;
        tl_address = address = d.a_address;
        size = d.a_size;
        source = d.a_source;
        tl_opcode = d.a_opcode;
        if (size > 6 || (address & ((1u << size) - 1))) return finish(false);
        remaining = size > 3 ? 1u << (size - 3) : 1;
        switch (tl_opcode) {
            case 0: case 1: // PutFullData / PutPartialData
                if (size != 2 || stores >= 2 || address != mailbox + 4 * stores ||
                    d.a_mask != (15u << (4 * stores))) return finish(false);
                (stores ? check : result) = d.a_data >> (32 * stores);
                ++stores;
                opcode = 0;
                break;
            case 4: opcode = 1; break; // Get
            case 6: opcode = 5; break; // AcquireBlock
            case 7: opcode = 4; remaining = 1; break; // AcquirePerm
            default: finish(false);
        }
    }

    bool step() {
        d.reset = cycles < 16;
        d.clock = 0;
        drive();
        d.eval();
        if (!d.reset) {
            if (d.exception) finish(false);
            commit = d.commit;
            mispredict = d.mispredict;
            if (commit) {
                ++commits;
                rob_head = d.head;
                instruction = d.instruction;
                // Count retired conditional increments and loop branches.
                ones += instruction == boom[7];
                pixels += instruction == boom[10];
            }
            if (mispredict) {
                ++recoveries;
                last_recovery = cycles + 1;
            }
            transfer();
        }
        d.clock = 1;
        d.eval();
        if (!status && stores == 2 && !remaining && !grant)
            finish(pixels == 32 && ones == 16 && result == ones && check == result + 1);
        return true;
    }
};
