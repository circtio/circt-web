// Browser boundary for the CPU-only PC. HdlModel supplies the same
// runner_run, bus and devices used by native Verilator and Arcilator.
extern "C" {
void *sim_wasm_alloc(size_t n) { return std::malloc(n); }
void sim_wasm_dealloc(void *p, size_t) { std::free(p); }

// The worker validates the floppy size and prepares the BIOS directly in
// guest memory. The boot map contains one file identifier per sector.
uint8_t *ao486_pc_mount(Model *m, const uint8_t *disk, const uint8_t *boot_map,
                        unsigned no_startup_key, double unix_seconds) {
  if (!m || !disk || !boot_map) return nullptr;
  auto &io = m->pc.io;
  auto &files = io.disks.boot_sectors;
  io.disks.floppy[0].assign(disk, disk + files.size() * 512);
  std::copy_n(boot_map, files.size(), files.begin());
  io.auto_key = !no_startup_key;
  io.seed_time(static_cast<std::time_t>(unix_seconds));
  return m->pc.memory.web_ram();
}

int ao486_key(Model *m, unsigned byte) {
  return m && byte <= 255 && m->pc.io.enqueue(byte);
}

// Order matches pcCounters in app/components/ao486/pc.ts.
uint32_t ao486_counter(Model *m, unsigned index) {
  if (!m) return 0;
  const auto &io = m->pc.io;
  switch (index) {
    case 0: return io.disks.read_count;
    case 1: return 0; // Read-only floppy
    case 2: return io.disks.last_sector;
    case 3: return io.key_count;
    case 4: return io.disks.boot_file;
    case 5: return io.startup_key_sent;
    default: return 0;
  }
}
}
