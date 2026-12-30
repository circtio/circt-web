# AO486 full-system DOS simulation

Native Verilator and the WebAssembly worker run the same
[MiSTer system.v](https://github.com/MiSTer-devel/ao486_MiSTer/blob/7429fac61c51356d88a1caed49d079f7ce439479/rtl/system.v).
Both start with reset asserted for 1,024 system clocks, run the original
workspace firmware through POST and boot the read-only MS-DOS 6.22 floppy.
The DOS image already has a minimal CONFIG.SYS and a visible AUTOEXEC.BAT
banner. Neither build alters the image or the BIOS, intercepts BIOS calls,
loads DOS directly into RAM or restores a boot snapshot.

## Run

The browser uses the checked-in WebAssembly file. Build the app per the
[web setup](../../../README.md) and open `?runner=ao486&demo=dos`.
The browser starts at Max, loads the verified media and presents the
80 × 25 VGA text screen. The display is initially blank while the BIOS
tests the machine. The DDR and VGA counts show that execution is advancing.
Type `VER` after the final `A:\>` to check the DOS version.

### Read the system map

Choose **AO486 · Full system** to see every direct instance of `system.v`
plus external DDR. The first row follows CPU requests through L2 to RAM.
The other rows show the I/O bus and controllers. Select a component for
its total and units. **Explore** opens its schematic with the display
still visible. For the smaller CPU-only map, use
`?runner=ao486_cpu&demo=dos-cpu`.

The [compiled sampler](activity.hpp) observes accepted strobes, interrupt
edges and writebacks on the system clock. It reads the VGA controller's
valid signal because the cache holds each byte read for two clocks.
The [map](../../../app/components/ao486/system_activity.ts) uses differences
between 32-bit counters, so a short burst between paints still registers.
Each light fades after activity. The bars show the last six seconds of
running time in 125 ms intervals on a logarithmic scale. **Pause** freezes
them. **Reset** clears the totals. A device with no events shows **Idle**.
The map runs without waveform capture.

| Block | What increments the total |
| --- | --- |
| AO486 | Pipeline writebacks, including iterations of string instructions |
| L2 cache, DDR | Accepted cache requests including DMA, or external read and write requests. Each DDR burst counts once. |
| I/O bus | All port reads and writes, including unmapped addresses |
| DMA, floppy | DMA register accesses plus bytes written to RAM, or floppy register accesses plus sectors read |
| PIC, PIT, RTC | Register accesses plus interrupt acknowledgements on the PIC or rising IRQ edges on the timers |
| VGA | Port accesses, bytes read or written through the VGA interface and vertical sync pulses |
| PS/2 | Port accesses, including port 61h shared with the PIT, plus acknowledged keyboard interrupts |
| IDE 0 and 1, joystick, sound, UART 1 and 2, MPU | Accesses to the respective device ports |

These totals use different units. One disk read can produce many DMA
events, a floppy interrupt and changes to the display.

![Full AO486 in the production web simulator showing the responses to VER and ECHO CIRCT](../../../bench/results/ao486-system.png)

For native use, set `CIRCT_WORKSPACE_ROOT` to an absolute path to a
[circt-workspace](https://github.com/circtio/circt-workspace) checkout.
Initialize its pinned MiSTer reference. Run commands below from circt-web.

```sh
git -C "$CIRCT_WORKSPACE_ROOT" submodule update --init examples/ao486/reference
python3 tools/ao486/system/build.py --native --run
```

On a terminal, type a line and press Return. Ctrl+D on an empty line exits.
With redirected input or output, the default run stops at the prompt.
Use `--run --cycles 10000` for a bounded reset-vector test. To run an
existing binary, use `build/verilator/ao486-system/native/ao486-system`.
The workspace's `examples/ao486/bin/ao486-system` also builds and launches
the executable. The optional `--software DIR` selects a local tree with
`rom/boot0.rom`, `rom/boot1.rom` and `bin/msdos622_boot.img`.

## Why one Backspace speeds up the boot

MS-DOS 6.22 polls for startup keys after reading CONFIG.SYS. The full
wait spans 37 BIOS timer ticks, about two guest seconds, or roughly
60 million system clocks. On the first timer interrupt acknowledged
during this check the external keyboard sends one Backspace. A Backspace
on an empty line ends the wait without executing a blank command. The
key travels over PS/2, through the HDL keyboard controller and interrupt
controller, and reaches the guest BIOS. User input disables the automatic
key for that boot. Reset rearms it.

Use `--no-startup-key` or append `&startupKey=off` to the browser URL
for an unassisted boot. This leaves all clocks, controller logic and the
disk unchanged. The separate CPU-only runner (`&board=cpu`) sends the
same key via its existing host keyboard when the guest polls INT 16h.
Only the CPU-only model uses host peripherals and BIOS patches.

## Hardware boundary

* Verilator elaborates the board as the top module. Its 17 direct
  instances are the ao486, cache, I/O bus, DMA, floppy, two IDE
  controllers, joystick, PIT, PS/2, RTC, sound, two UARTs, MPU, VGA
  and PIC. The CPU includes its L1 cache. GHDL synthesizes both variants
  of the upstream VHDL UART. See the [staging notes](rtl/README.md)
  for the FPGA RAM equivalents and static initializer changes.
* The common [clock loop](board.hpp) supplies 30 MHz system and VGA
  input clocks. The VGA pixel divider receives the actual simulated
  input rate. The MiSTer FPGA shell normally supplies a 90 MHz VGA clock.
  This configuration covers the DOS text modes. Serial, MPU and audio
  clocks use phase accumulators at 1.8432 MHz, 3 MHz and 24.576 MHz.
  The outer MiSTer shell, HPS bridge and PLLs remain outside the top.
* External DDR has 16 MiB, zeroed on reset except the BIOS at 0xF0000
  and VGA ROM at 0xC0000. The adapter accepts byte-masked writes and
  returns 64-bit read bursts starting on the next clock. The memory
  inspector is read-only and can lag data inside the hardware caches.
* The [external device adapter](devices.hpp) sets CMOS, drive geometry
  and write protection through management pins. When the HDL floppy
  controller requests a sector the adapter supplies 512 bytes through
  its management FIFO. The board performs the DMA transfer and raises
  IRQ6. A FAT12 index identifies the startup files for display and key
  timing. The two IDE controllers have no disks attached. The keyboard
  generates 12.5 kHz PS/2 frames including parity and break codes.
* The text display reads both VGA memory planes and the CRTC start and
  cursor registers. The UI renders the text using the VGA BIOS font.
  Graphics modes and sound playback are outside this DOS demo. The
  hierarchy comes from the elaborated RTL. [Read-only samples](pins.def)
  expose activity and counts without driving internal signals.

## Build and verify

Tested on Linux with Python 3.12.14, Verilator 5.032, GHDL 5.0.1 with
Verilog synthesis support, Clang 19.1.7, GNU Make and Emscripten 3.1.69.
Use a C++17 compiler with C++20 coroutine support for the timing tests.
Set `VERILATOR`, `GHDL` or `CXX` to override the default tools. The
builder stages files outside the upstream checkout. Use `-j 2` to
limit parallel compiles.

The optional native `--pgo` build needs Clang, compiler-rt's profiling
runtime and a matching `llvm-profdata`. Training uses 450,000 BIOS clocks
with the selected media, then a separate build uses the profile. It
does not alter the board clocks or skip POST. Subsequent runs reuse
matching objects and profiles. Both native builds target the local CPU
with `-march=native`. Use a fresh build directory after changing machines.

```sh
CXX=clang++-19 LLVM_PROFDATA=llvm-profdata-19 python3 tools/ao486/system/build.py --native --pgo -j 2 --run --benchmark
```

To verify the build and hardware, run the following from circt-web.

```sh
python3 -B -m unittest discover -s tools/ao486/system/test
# Build both executables and run the hardware checks.
python3 tools/ao486/system/build.py --test
# Regenerate and compare every shipped full-system artifact.
python3 tools/ao486/system/build.py --check
bun run typecheck
bun run test:short
bun run build:prod
bunx playwright install chromium --only-shell
CIRCT_TEST_DOS_BOOT=1 RHDL_TEST_DIST_ONLY=1 RHDL_REQUIRE_CHROMIUM=1 bun test test/integration/ao486_dos.test.ts
```

Use `--native` or `--wasm` to build one target. The [source archive](../../../assets/ao486/system_source.tar.gz)
contains the HDL inputs, adapter, scripts and hardware tests needed to
rebuild the module without the workspace, ROMs or disk. Extract it and
follow BUILD.txt. Keep the [license notices](../../../assets/ao486/system_licenses/NOTICE.txt)
with the model. The combined model is distributed under GPLv3.

## Benchmark

From circt-web, use the native executable and production bundle built
above. Set `CIRCT_WORKSPACE_ROOT` for the standalone executable and
run one benchmark at a time.

```sh
build/verilator/ao486-system/native/ao486-system --benchmark > /tmp/ao486-native.jsonl
bun run bench:ao486 --compare /tmp/ao486-native.jsonl > /tmp/ao486-worker.jsonl
bun run bench:ao486 --ui > /tmp/ao486-ui.jsonl
```

Add `--no-startup-key` to **each** command for the full startup wait.
The first two commands test the same cold reset with the media mounted.
They sample every 10,000 clocks, then type `VER` followed by `ECHO CIRCT`.
The first DOS prompt is the one after the PROMPT command in AUTOEXEC.BAT.
A banner, a transient prompt during the boot script or an echoed command
alone cannot pass. Both commands must produce the expected output and
return to the prompt before 100 million clocks.

The second command runs the production simulation worker in headless
Chromium. It compares all non-timing fields against native, including
the PC, memory bus counts, floppy reads, DMA bytes, interrupts, key
counts, VGA frame counts and a checksum of the text, attributes and
cursor. The third loads the production app at Max, waits for visible
updates and submits commands using **Send line**. UI samples need not
land on the same cycle as the fixed batches. The UI records time since
navigation separately from time since the first running sample.
At the prompt and after `ECHO`, the UI JSON also includes the 18 visible
totals as `map_*` fields. Set `CIRCT_AO486_SCREENSHOT` to a PNG path to
save that final screen.

### Initial full-board measurements before the device map

These are medians of three cold boots per target on a Linux x86-64 VM
with an Intel Xeon Platinum 8573C. The browser tests used headless
Chromium 145.0.7632.6. Each trial starts with a fresh guest. The native
build uses Clang 19.1.7 with `-O3 -march=native`. The worker uses the
original WebAssembly module in the production bundle. The rates are
simulated system clocks per wall second through the prompt.

| Target | Prompt | Range | Rate | VER complete | ECHO complete |
| --- | ---: | ---: | ---: | ---: | ---: |
| Native Verilator | 122.4 s | 115.8–123.6 s | 153.2 kHz | 127.8 s | 141.6 s |
| Chromium worker | 153.5 s | 151.6–157.1 s | 122.2 kHz | 160.4 s | 176.7 s |
| Chromium UI at Max | 169.1 s | 163.0–172.4 s | 110.8 kHz | 176.8 s | 194.9 s |

Times are cumulative. The UI row starts at the first running sample.
Including page load on the local server, the median time from navigation
to the visible prompt was **170.2 seconds**. The toolbar shows the recent
running rate, which varies during boot.

The native executable and the worker matched at every fixed checkpoint
in all three trials. The first floppy request appeared at 11.45 million
clocks, about 61% of the way to the prompt. At 18.75 million clocks,
the floppy controller had supplied 298 sectors. DMA had transferred
152,576 bytes. The CPU had acknowledged 134 floppy interrupts and two
keyboard interrupts. The VGA controller had produced 43 frames.

### Effect of the startup key

For comparison, one more cold boot per target used the same binaries,
ROMs and disk with `--no-startup-key`. This table compares the time to
the usable prompt. The UI times include page navigation.

| Target | Automatic key, median of 3 | Full wait, 1 run | Time saved |
| --- | ---: | ---: | ---: |
| Native Verilator | 122.4 s | 489.9 s | 367.5 s |
| Chromium worker | 153.5 s | 668.9 s | 515.5 s |
| Chromium UI at Max | 170.2 s | 720.1 s | 549.9 s |

With no input, the CPU acknowledged 37 timer ticks during the DOS key
check and zero keyboard interrupts before the prompt. The prompt appeared
at 77.98 million clocks. The automatic key saved **59.23 million clocks
(76%)**. The full wait and automatic key paths produced identical VGA
checksums at the final prompt and after each command. The worker matched
native at all eight checkpoints with the key disabled too.

The [trial data](../../../bench/results/ao486-system.json) includes
per-run times, the shared guest checkpoints, UI samples, tool versions
and the SHA-256 digests of the tested module and media. Timings depend on
the host CPU, browser and system load.
