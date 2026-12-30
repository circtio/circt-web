#include "board.hpp"

#include <cstdlib>

double sc_time_stamp() { return 0; }

class SystemModel : public Board {
 public:
  void run(uint32_t ticks) { Board::run<true>(ticks); }

  enum Signal {
#define PIN(name, width, expr) s_##name,
#include "pins.def"
#undef PIN
    count
  };

  static constexpr const char* names[] = {
#define PIN(name, width, expr) #name,
#include "pins.def"
#undef PIN
  };

  static constexpr char csv[] =
#define PIN(name, width, expr) #name ","
#include "pins.def"
#undef PIN
  ;

  static unsigned index(const char* name) {
    if (name) {
      for (unsigned i = 0; i < count; ++i)
        if (!std::strcmp(name, names[i])) return i;
    }
    return count;
  }

  uint32_t sample(unsigned id, bool bits) const {
    switch (id) {
#define PIN(name, width, expr) case s_##name: return bits ? width : (expr);
#include "pins.def"
#undef PIN
      default: return 0;
    }
  }
};

extern "C" {
void* sim_wasm_alloc(size_t size) { return std::malloc(size); }
void sim_wasm_dealloc(void* data, size_t) { std::free(data); }

SystemModel* sim_create(const char*, size_t, unsigned, char** error) {
  if (error) *error = nullptr;
  const char* args[] = {""};
  Verilated::commandArgs(1, args);
  auto* board = new SystemModel();
  board->reset();
  return board;
}

void sim_destroy(SystemModel* m) { delete m; }
void sim_free_error(char* error) { std::free(error); }

int sim_get_caps(SystemModel* m, unsigned* flags) {
  if (!m || !flags) return 0;
  *flags = (1u << 0) | (1u << 6); // indexed signals and batched runner
  return 1;
}

int sim_signal(SystemModel* m, unsigned op, const char* name, unsigned idx,
               unsigned, uint32_t* out) {
  if (!m || !out) return 0;
  *out = 0;
  if (op != 4 && op != 5) idx = m->index(name);
  if (op == 0) {
    *out = idx < m->count;
    return 1;
  }
  if (idx >= m->count) return 0;
  switch (op) {
    case 1: *out = idx; return 1;
    case 2: case 4: case 6: *out = m->sample(idx, op == 6); return 1;
    default: return 0; // no pokes
  }
}

int sim_exec(SystemModel* m, unsigned op, uint32_t n, unsigned, uint32_t* out, char**) {
  if (!m || !out) return 0;
  *out = 0;
  switch (op) {
    case 0: return 1;
    case 1: case 2: m->run(1); return 1;
    case 5: m->reset(); return 1;
    case 6: m->run(n); *out = n; return 1;
    case 7: *out = m->count; return 1;
    default: return 0;
  }
}

int sim_trace(SystemModel*, unsigned, const char*, uint32_t*) { return 0; }

size_t sim_blob(SystemModel* m, unsigned op, char* dst, size_t capacity) {
  if (!m || op != 1) return 0;
  const size_t size = sizeof(m->csv) - 2; // omit trailing comma and NUL
  if (!dst) return size;
  size_t len = size < capacity ? size : capacity;
  std::memcpy(dst, m->csv, len);
  return len;
}

int runner_get_caps(SystemModel* m, unsigned* caps) {
  if (!m || !caps) return 0;
  caps[0] = 7; // AO486
  caps[1] = caps[2] = 0;
  caps[3] = 3; // kind and mode
  return 1;
}

uint64_t runner_probe(SystemModel* m, unsigned op, unsigned) {
  return !m ? 0 : op == 0 ? 7 : op == 1 ? 1 : 0;
}

int runner_run(SystemModel* m, uint32_t n, uint8_t key, unsigned ready,
               unsigned, uint32_t* out) {
  if (!m || !out) return 0;
  const uint32_t writes = m->vga_writes, audio = m->speaker_toggles, frames = m->frames;
  out[1] = ready && m->devices.enqueue(key);
  m->run(n);
  out[0] = m->vga_writes != writes;
  out[2] = n;
  out[3] = m->speaker_toggles - audio;
  out[4] = m->frames - frames;
  return 1;
}

int ao486_mount(SystemModel* m, const uint8_t* boot0, const uint8_t* boot1,
                const uint8_t* disk, unsigned no_startup_key) {
  if (!m || !boot0 || !boot1 || !disk) return 0;
  m->auto_startup_key = !no_startup_key;
  m->mount(boot0, boot1, disk);
  return 1;
}

int ao486_load_program(SystemModel* m, uint32_t address, const uint8_t* bytes, uint32_t size) {
  return m && m->load_program(address, bytes, size);
}

int ao486_key(SystemModel* m, unsigned byte) {
  if (!m || byte > 255 || !Devices::supports(byte)) return -1;
  return m->devices.enqueue(byte);
}

const uint8_t* ao486_screen(SystemModel* m) { return m ? m->screen().data() : nullptr; }

uint32_t ao486_read_memory(SystemModel* m, uint32_t address, uint8_t* dst, uint32_t size) {
  return m && dst ? m->read(address, dst, size) : 0;
}
}
