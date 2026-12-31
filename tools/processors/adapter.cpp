// Compact, read-only simulator ABI shared by the processor and accelerator boards.
// Each reset creates both a new model and new board memory. A completed
// board stays at the last sampled edge until the next reset.
#include <verilated.h>
#include <algorithm>
#include <array>
#include <cstdint>
#include <cstdlib>
#include <cstring>
#include <memory>

double sc_time_stamp() { return 0; }

struct Samples {
#define PIN(name, width) uint32_t name = 0;
#include "pins.def"
#undef PIN

    static constexpr char names[] =
#define PIN(name, width) #name ","
#include "pins.def"
#undef PIN
    ;
    static constexpr struct {
        const char* name;
        unsigned width;
        uint32_t Samples::*field;
    } pins[] = {
#define PIN(name, width) {#name, width, &Samples::name},
#include "pins.def"
#undef PIN
    };
    static constexpr unsigned count = sizeof(pins) / sizeof(pins[0]);

    static unsigned index(const char* name) {
        if (name)
            for (unsigned i = 0; i < count; ++i)
                if (!std::strcmp(name, pins[i].name)) return i;
        return count;
    }

    // 0 = running, 1 = checked, 2 = unexpected transaction or result, 3 = timeout.
    void finish(bool ok) { status = ok ? 1 : 2; }
};

#include "guest.hpp"
#include "board.hpp"

struct Processor {
    unsigned variant = 0;
    std::unique_ptr<VerilatedContext> context;
    std::unique_ptr<Board> board;
};

extern "C" {
void* sim_wasm_alloc(size_t size) { return std::malloc(size); }
void sim_wasm_dealloc(void* data, size_t) { std::free(data); }
void sim_free_error(char* error) { std::free(error); }

Processor* sim_create(const char*, size_t, unsigned, char** error) {
    if (error) *error = nullptr;
    return new Processor;
}

void sim_destroy(Processor* p) { delete p; }

int processor_reset(Processor* p, unsigned variant) {
    if (!p || variant >= Board::variants) return 0;
    p->board.reset();
    p->context = std::make_unique<VerilatedContext>();
    static const char* args[] = {"processor"};
    p->context->commandArgs(1, args);
    p->context->threads(1);
    p->context->useNumaAssign(false);
    p->variant = variant;
    p->board = std::make_unique<Board>(*p->context, variant);
    return 1;
}

unsigned processor_run(Processor* p, unsigned count, unsigned interactive) {
    if (!p || !p->board) return 0;
    Board& board = *p->board;
    const unsigned start = board.cycles;
    unsigned events = 0;
    while (!board.status && board.cycles - start < count) {
        if (board.step()) ++board.cycles;
        if (!board.status && p->context->gotFinish()) board.finish(false);
        if (!board.status && board.cycles >= Board::limit) board.status = 3;
        // T1 can spend many pad transitions in cold reset before the
        // first monitored CPU clock. Yield to Pause during that interval.
        if (interactive && ++events >= Board::quantum) break;
    }
    return board.cycles - start;
}

int sim_get_caps(Processor* p, unsigned* flags) {
    if (!p || !flags) return 0;
    *flags = 1u | (1u << 6); // indexed signals and batched runner
    return 1;
}

int sim_signal(Processor* p, unsigned op, const char* name, unsigned index, unsigned, uint32_t* out) {
    if (!p || !out) return 0;
    if (op != 4 && op != 5) index = Samples::index(name);
    *out = 0;
    if (op == 0) { *out = index < Samples::count; return 1; }
    if (index >= Samples::count) return 0;
    const auto& pin = Samples::pins[index];
    switch (op) {
        case 1: *out = index; return 1;
        case 2: case 4: *out = p->board ? (*p->board).*pin.field : 0; return 1;
        case 6: *out = pin.width; return 1;
        default: return 0;
    }
}

int sim_exec(Processor* p, unsigned op, uint32_t n, unsigned, uint32_t* out, char**) {
    if (!p || !out) return 0;
    *out = 0;
    switch (op) {
        case 0: return 1;
        case 1: case 2: processor_run(p, 1, 0); return 1;
        case 5: return processor_reset(p, p->variant);
        case 6: *out = processor_run(p, n, 0); return 1;
        case 7: *out = Samples::count; return 1;
        default: return 0;
    }
}

int sim_trace(Processor*, unsigned, const char*, uint32_t*) { return 0; }

size_t sim_blob(Processor* p, unsigned op, char* dst, size_t capacity) {
    if (!p || op != 1) return 0;
    const size_t size = sizeof(Samples::names) - 2; // omit trailing comma and NUL
    if (!dst) return size;
    const size_t length = std::min(capacity, size);
    std::memcpy(dst, Samples::names, length);
    return length;
}

int runner_get_caps(Processor* p, unsigned* caps) {
    if (!p || !caps) return 0;
    caps[0] = 8; // processor
    caps[1] = caps[2] = 0;
    caps[3] = 3;
    return 1;
}

uint64_t runner_probe(Processor* p, unsigned op, unsigned) {
    return !p ? 0 : op == 0 ? 8 : op == 1 ? 1 : 0;
}

unsigned runner_mem(Processor* p, unsigned op, unsigned space, unsigned offset,
                    uint8_t* dst, unsigned size, unsigned) {
    if (!p || !p->board || !dst || op != 1 || space != 0) return 0;
    for (unsigned i = 0; i < size; ++i) dst[i] = p->board->read(offset + i);
    return size;
}

int runner_control(Processor*, unsigned, unsigned, unsigned) { return 0; }

int runner_run(Processor* p, uint32_t n, uint8_t, unsigned, unsigned, uint32_t* out) {
    if (!p || !out) return 0;
    out[0] = out[1] = out[3] = out[4] = 0;
    out[2] = processor_run(p, n, 0);
    return 1;
}
}
