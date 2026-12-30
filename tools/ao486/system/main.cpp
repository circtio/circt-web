// Native system.v console and cold-boot benchmark. The core and bus adapter
// are identical to the WebAssembly build. Only presentation and input differ.
#include "board.hpp"

#include <algorithm>
#include <charconv>
#include <chrono>
#include <cmath>
#include <cstdlib>
#include <fstream>
#include <iostream>
#include <poll.h>
#include <stdexcept>
#include <string>
#include <unistd.h>

double sc_time_stamp() { return 0; }

namespace {
using Clock = std::chrono::steady_clock;
using Bytes = std::vector<uint8_t>;
constexpr unsigned quantum = 10000;

struct Options {
  std::string software;
  bool benchmark = false, auto_startup_key = true;
  uint64_t limit = 0;
};

void help() {
  std::cout <<
    "Usage: ao486-system [--benchmark] [--no-startup-key] [--cycles N] [--software DIR]\n"
    "  Boot the workspace MS-DOS 6.22 floppy on the full Verilated system.v.\n"
    "  On a terminal, type a line and press Return. Ctrl+D exits.\n"
    "  Without a terminal, stop at the prompt unless running a benchmark or cycle limit.\n"
    "  --benchmark    Emit JSON lines, run VER and ECHO CIRCT, and verify their output.\n"
    "  --no-startup-key  Wait for the DOS timer instead of sending a PS/2 Backspace.\n"
    "  --cycles N     Stop at this many system clocks (benchmark timeout by default 100M).\n"
    "  --software DIR Directory containing rom/boot[01].rom and bin/msdos622_boot.img.\n";
}

Options parse(int argc, char** argv) {
  Options opt;
  for (int i = 1; i < argc; ++i) {
    const std::string arg = argv[i];
    if (arg == "--help" || arg == "-h") {
      help();
      std::exit(0);
    } else if (arg == "--software" && i + 1 < argc) {
      opt.software = argv[++i];
    } else if (arg == "--cycles" && i + 1 < argc) {
      const std::string value = argv[++i];
      const auto* end = value.data() + value.size();
      auto result = std::from_chars(value.data(), end, opt.limit);
      if (result.ec != std::errc() || result.ptr != end || !opt.limit)
        throw std::invalid_argument("--cycles expects a positive integer");
    } else if (arg == "--benchmark") {
      opt.benchmark = true;
    } else if (arg == "--no-startup-key") {
      opt.auto_startup_key = false;
    } else {
      throw std::invalid_argument("Unknown or incomplete argument: " + arg);
    }
  }
  if (opt.software.empty()) {
    const char* root = std::getenv("CIRCT_WORKSPACE_ROOT");
    opt.software = std::string(root ? root : ".") + "/examples/ao486/software";
  }
  return opt;
}

Bytes load(const std::string& path, size_t size) {
  std::ifstream in(path, std::ios::binary | std::ios::ate);
  Bytes data(size);
  if (in.tellg() != std::streampos(size) ||
      !in.seekg(0).read(reinterpret_cast<char*>(data.data()), size))
    throw std::runtime_error("Missing or wrong size: " + path);
  return data;
}

std::string render(const Board::Screen& pixels) {
  std::string text;
  for (unsigned i = 0; i < Board::rows * Board::columns; ++i) {
    unsigned c = pixels[2 * i];
    text += c >= 32 && c < 127 ? char(c) : ' ';
    if ((i + 1) % Board::columns == 0) {
      while (!text.empty() && text.back() == ' ') text.pop_back();
      text += '\n';
    }
  }
  while (!text.empty() && text.back() == '\n') text.pop_back();
  return text;
}

void enqueue(Board& board, const std::string& keys) {
  for (unsigned char c : keys)
    if (!board.devices.enqueue(c)) throw std::runtime_error("Unsupported key or full PS/2 queue");
}

void milestone(const char* name, Board& board, double ms) {
  uint32_t hash = 2166136261u;
  for (uint8_t byte : board.screen()) hash = (hash ^ byte) * 16777619u;
  std::cout << "{\"stage\":\"" << name << "\",\"cycles\":" << board.cycles
            << ",\"elapsed_ms\":" << std::fixed << ms << ",\"hz\":" << std::llround(board.cycles * 1000 / ms)
            << ",\"pc\":" << board.pc() << ",\"ddr_reads\":" << board.ddram_reads
            << ",\"ddr_writes\":" << board.ddram_writes << ",\"vga_writes\":" << board.vga_writes
            << ",\"frames\":" << board.frames << ",\"irqs\":" << board.irq_count
            << ",\"irq1\":" << board.irq1_count << ",\"irq6\":" << board.irq6_count
            << ",\"config_ticks\":" << board.devices.config_ticks << ",\"dma_bytes\":" << board.dma_bytes
            << ",\"sectors\":" << board.devices.sectors_read << ",\"floppy_errors\":" << board.devices.errors
            << ",\"keys\":" << board.devices.keys << ",\"screen_fnv32\":" << hash << "}" << std::endl;
}

bool keyboard(Board& b) {
  pollfd input{STDIN_FILENO, POLLIN, 0};
  if (poll(&input, 1, 0) <= 0) return true;
  char data[256];
  const auto n = read(STDIN_FILENO, data, sizeof(data));
  if (n <= 0) return false;
  for (int i = 0; i < n; ++i)
    if (!b.devices.enqueue(data[i])) std::cerr << "Key ignored (US ASCII keyboard or queue full)\n";
  return true;
}

int run(const Options& opt) {
  const auto bios = load(opt.software + "/rom/boot0.rom", Board::bios_size);
  const auto vga = load(opt.software + "/rom/boot1.rom", Board::vga_size);
  const auto disk = load(opt.software + "/bin/msdos622_boot.img", Board::disk_size);
  Board b;
  b.auto_startup_key = opt.auto_startup_key;
  b.mount(bios.data(), vga.data(), disk.data());
  const bool interactive = !opt.benchmark && !opt.limit && isatty(STDIN_FILENO) && isatty(STDOUT_FILENO);
  const uint64_t limit = opt.limit ? opt.limit : interactive ? UINT64_MAX : 100000000;
  std::string previous;
  bool floppy = false, dos = false, wait = false, command = false;
  enum { BOOT, VER, ECHO } phase = BOOT;
  if (interactive) std::cerr << "Booting system.v. Waiting for VGA text. Press Ctrl+D to exit.\n";
  const auto start = Clock::now();
  while (b.cycles < limit) {
    b.run(std::min<uint64_t>(quantum, limit - b.cycles));
    const auto text = render(b.screen());
    const auto ms = std::chrono::duration<double, std::milli>(Clock::now() - start).count();
    const auto mark = [&](const char* name) {
      if (opt.benchmark) milestone(name, b, ms);
    };
    if (b.devices.errors) throw std::runtime_error("Unsupported drive request or out-of-range sector");
    if (interactive && !keyboard(b)) return 0;
    if (!opt.benchmark && text != previous) {
      if (interactive) std::cout << "\033[2J\033[H";
      std::cout << text << std::endl;
      previous = text;
    }
    if (b.cycles == quantum) mark("reset");
    if (!floppy && b.devices.sectors_read) {
      floppy = true;
      mark("floppy");
    }
    if (!dos && text.find("Starting MS-DOS") != std::string::npos) {
      dos = true;
      mark("dos");
    }
    if (!wait && b.devices.boot_file == 3 && b.devices.config_ticks) {
      wait = true;
      mark("startup_wait");
      if (interactive && b.devices.startup_key_sent) std::cerr << "Sent startup Backspace over PS/2.\n";
    }
    if (!command && b.devices.boot_file >= 4) {
      command = true;
      mark("command");
    }
    if (!opt.benchmark && (!interactive || text.empty()) && (b.cycles % 1000000 == 0 || b.cycles == limit)) {
      std::cerr << b.cycles << " cycles, " << std::llround(b.cycles * 1000 / ms) << " Hz, "
                << b.frames << " frames, " << b.devices.sectors_read << " sectors, "
                << b.dma_bytes << " DMA bytes, " << b.irq_count << " IRQs\n";
    }
    const bool prompt = text.size() >= 4 && !text.compare(text.size() - 4, 4, "A:\\>");
    if (!prompt) continue;
    if (phase == BOOT && text.find("PROMPT $P$G") != std::string::npos) {
      if (!opt.benchmark) {
        if (!interactive && !opt.limit) return 0;
        continue;
      }
      if (!dos || !command || b.devices.boot_file != 5 || !b.irq6_count || !b.frames ||
          b.dma_bytes != b.devices.sectors_read * 512)
        throw std::runtime_error("Incomplete DOS boot, floppy DMA, IRQ6 or VGA evidence");
      if (b.devices.startup_key_sent != opt.auto_startup_key || b.devices.keys != unsigned(opt.auto_startup_key)
          || b.irq1_count != (opt.auto_startup_key ? 2u : 0u)
          || b.devices.config_ticks != (opt.auto_startup_key ? 1u : 37u))
        throw std::runtime_error("Unexpected startup key or timer count");
      mark("prompt");
      enqueue(b, "VER\r");
      phase = VER;
    } else if (phase == VER && text.find("MS-DOS Version 6.22") != std::string::npos) {
      mark("ver");
      enqueue(b, "ECHO CIRCT\r");
      phase = ECHO;
    } else if (phase == ECHO && text.find("\nCIRCT\n") != std::string::npos && b.irq1_count) {
      mark("echo");
      std::cerr << text << '\n';
      return 0;
    }
  }
  if (!opt.benchmark && opt.limit) return 0;
  std::cerr << render(b.screen()) << "\nCycle limit reached before DOS verification completed\n";
  return 1;
}
} // namespace

int main(int argc, char** argv) try {
  const auto options = parse(argc, argv);
  Verilated::commandArgs(argc, argv);
  return run(options);
} catch (const std::exception& error) {
  std::cerr << "ao486-system: " << error.what() << '\n';
  return 2;
}
