// Live L2 witness decoding for tso_fs8cvs. The physical mappings and
// syndrome layout are shared with examples/sparc_t1/utilities/l2.rb.
#pragma once
#include "simulation/l2/preload.hpp"
#include "simulation/chip8.hpp"

namespace chip8 {
using sparc_t1::l2::Watch;
using sparc_t1::physical::field;
using Results = std::array<uint8_t, 129>;

inline unsigned ecc(uint32_t word) {
    unsigned code = 0, bit = 0;
    for (unsigned pos = 3; pos <= 38; ++pos) {
        if (!(pos & (pos - 1))) continue;
        if ((word >> bit++) & 1) code ^= pos | ((1u ^ __builtin_parity(pos)) << 6);
    }
    return code;
}

inline const uint32_t* row(const Watch& watch, const std::string& path, int index, int width) {
    for (const auto& item : watch)
        if (item.index == index && item.path == path && item.width == width)
            return static_cast<const uint32_t*>(item.data);
    return nullptr;
}

// Select the current owner, including checking both VUAD parity bits.
// The way used during preload might now be invalid or hold a different tag.
inline bool sector(const Watch& watch, uint64_t pa, uint8_t* bytes) {
    const auto bank = std::to_string((pa >> 6) & 3);
    const unsigned set = (pa >> 8) & 1023, tag = pa >> 18;
    const auto prefix = "sctag" + bank;
    const auto* vuad = row(watch, prefix + ".subarray_" + std::to_string(8 + (set >> 7)) + ".inq_ary",
                           (set >> 2) & 31, 108);
    if (!vuad) return false;
    unsigned dirty = 0, valid = 0;
    for (unsigned i = 0; i < 13; ++i) {
        const unsigned offset = (set & 3) + 4 * i;
        dirty |= field(vuad, offset, 1) << i;
        valid |= field(vuad, 52 + offset, 1) << i;
    }
    if (__builtin_parity(dirty) || __builtin_parity(valid)) return false;
    const uint32_t* data = nullptr;
    for (unsigned way = 0; way < 12; ++way) {
        if (!(valid & (1u << way))) continue;
        const std::string pair = std::string("0123456789ab").substr(way & ~1u, 2);
        const auto name = ".way" + std::to_string(way & 1);
        const auto* entry = row(watch, prefix + ".tag.subbank" + pair + name, set, 28);
        if (!entry) return false;
        if ((*entry >> 6) != tag) continue;
        const auto code = ecc(tag);
        if (data || (*entry & 63) != (((code & 31) << 1) | (code >> 6))) return false;
        data = row(watch, "scdata" + bank + ".subbank_" + std::to_string(3 - ((pa >> 4) & 3)) +
                   ".data_array_" + std::to_string(way / 4) + ".mem_" + std::to_string((way >> 1) & 1) +
                   name + "_decc", set, 156);
        if (!data) return false;
    }
    if (!data) return false;
    for (unsigned i = 0; i < 4; ++i) {
        const uint64_t pair = field(data, (3 - i) * 39, 39);
        const uint32_t word = pair >> 7;
        if ((pair & 127) != ecc(word)) return false;
        for (unsigned j = 0; j < 4; ++j) bytes[4 * i + j] = word >> (24 - 8 * j);
    }
    return true;
}

inline bool readback(const Watch& watch, Results& bytes) {
    uint8_t barrier[16];
    if (!sector(watch, 0x4c540, barrier) || barrier[0] != 32) return false;
    bytes[128] = barrier[0];
    for (unsigned offset = 0; offset < 128; offset += 16)
        if (!sector(watch, 0x1170000000ULL + offset, &bytes[offset])) return false;
    for (unsigned i = 0; i < 128; ++i) {
        const uint32_t word = 0x60000003 + 8 * (i / 4);
        if (bytes[i] != uint8_t(word >> (24 - 8 * (i & 3)))) return false;
    }
    return true;
}
}  // namespace chip8
