# AO486 full-system DOS simulation

Native Verilator and the WebAssembly worker run the same
[MiSTer system.v](https://github.com/MiSTer-devel/ao486_MiSTer/blob/7429fac61c51356d88a1caed49d079f7ce439479/rtl/system.v).
Both use the same editable Ruby CPU as the CPU-only board. The
[hardware stage](rtl/README.md) replaces the Quartus CPU and L1 with
the SystemVerilog emitted by CIRCT from `examples/ao486/raised`.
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
export CIRCT_WORKSPACE_ROOT=/absolute/path/to/circt-workspace
git -C "$CIRCT_WORKSPACE_ROOT" submodule update --init examples/ao486/reference
export BUNDLE_GEMFILE="$CIRCT_WORKSPACE_ROOT/Gemfile"
python3 tools/ao486/system/build.py --native --run
```

On a terminal, type a line and press Return. Ctrl+D on an empty line exits.
With redirected input or output, the default run stops at the prompt.
Use `--run --cycles 10000` for a bounded reset-vector test. To run an
existing binary, use `build/verilator/ao486-system/native/ao486-system`.
The workspace's `examples/ao486/bin/ao486-system` also builds and launches
the executable. The optional `--software DIR` selects a local tree with
`rom/boot0.rom`, `rom/boot1.rom` and `bin/msdos622_boot.img`.

Set `AO486_RUBY_DIR` to test an edited copy of the CPU with
`--native`. Web builds always use the workspace's raised tree. For
an independent baseline with the original Quartus CPU, build
`python3 tools/ao486/system/build.py --native --reference-cpu`.
Its executable and caches live under
`build/verilator/ao486-system/reference-cpu/`. This native-only switch
cannot publish or check WebAssembly.

To compare the two CPUs on the complete board, build both and run the
same floppy and ROMs through reset, POST, the DOS prompt, `VER` and
`ECHO CIRCT`. The check requires eight ordered milestones with identical
guest clocks, PCs, peripheral counts and VGA hashes, plus the same final
text screen. It excludes host timings. The output is the Ruby CPU's
JSON lines for the browser benchmark.

```sh
python3 tools/ao486/system/build.py --native --test
python3 tools/ao486/system/build.py --native --reference-cpu
python3 tools/ao486/system/test/compare_boot.py > /tmp/ao486-native.jsonl
python3 tools/ao486/system/test/compare_boot.py --no-startup-key > /tmp/ao486-wait.jsonl
```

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

Use the workspace Ruby bundle and pinned CIRCT tools. Run
`bundle exec rake deps:verilator` from the workspace root and follow
its PATH instructions. Both the executable and runtime headers must
match [Verilator 5.048](../../verilator.version). The Linux web build
uses Python 3.9+, GHDL 5.0.1 with Verilog synthesis support, GNU Make
and Emscripten 4.0.12.
Use a C++17 compiler with C++20 coroutine support for the timing tests.
Set `VERILATOR`, `GHDL` or `CXX` to override the default tools. The
builder stages files outside the upstream checkout. Use `-j 2` to
limit parallel compiles.

To rebuild from the [downloadable sources](../../../assets/ao486/system_source.tar.gz),
extract the archive and follow the setup in `ao486-system/BUILD.txt`.
It identifies the SDK revision, host tools and exact board inputs.
The rebuild reads the archived Ruby files. Compare the new `ao486.sv`
and `cpu.json` under `build/verilator/ao486-system` with their copies
under `derived` to check the CPU export separately.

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
contains the editable Ruby CPU, exact generated SystemVerilog, upstream
HDL, adapter, scripts and hardware tests. Follow BUILD.txt to rebuild
with the SDK toolchain and no ROMs or disk. The build compiles the
included Ruby and never loads the saved SystemVerilog as a substitute. Keep the [license notices](../../../assets/ao486/system_licenses/NOTICE.txt)
with the model. The combined model is distributed under GPLv3.

## Benchmark

From circt-web, use the native executable and production bundle built
above. Set `CIRCT_WORKSPACE_ROOT` for the standalone executable and
run one benchmark at a time.

```sh
build/verilator/ao486-system/native/ao486-system --benchmark > /tmp/ao486-native.jsonl
bun run bench:ao486 --compare /tmp/ao486-native.jsonl > /tmp/ao486-worker.jsonl
bun run bench:ao486 --ui > /tmp/ao486-ui.jsonl
bun run bench:ao486 --ui --cpu-only > /tmp/ao486-cpu-ui.jsonl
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
At the prompt and after `ECHO`, the full-board UI JSON also includes the
18 visible totals as `map_*` fields. The fourth command runs the same
visible prompt and command checks in the CPU-only demo and records its
keyboard event count. That model has host devices and a different clock
count. Compare elapsed times across the two demos. Use `--compare` only
for the full-board worker and native pair. Set `CIRCT_AO486_SCREENSHOT`
to a PNG path to save the final screen.

## Historical Quartus CPU measurements

The tables, traces and screenshots below describe the original
full-system implementation before the switch to the Ruby CPU. Re-run
the commands above to measure a new build.

### Cold boots with the System map

These are cumulative wall times for fresh boots on an Intel Xeon Platinum
8573C Linux VM. Each row shows the median of three trials. The range is
the shortest and longest time to the prompt. The native trials ran one
at a time on the same vCPU using Clang 19.1.7. The production browser
trials used Chromium 145.0.7632.6 with the System tab visible for UI
measurements. UI timing starts at the first running sample. All tests
used the same ROMs, read-only DOS disk and automatic Backspace.

| Target | Prompt | Range | Rate | VER complete | ECHO complete |
| --- | ---: | ---: | ---: | ---: | ---: |
| Initial native 5.032 | 130.0 s | 128.8–133.4 s | 144.2 kHz | 135.1 s | 149.0 s |
| Native 5.032 | 132.9 s | 121.3–134.3 s | 141.0 kHz | 138.4 s | 152.6 s |
| Native 5.032, PGO | 121.4 s | 106.9–128.0 s | 154.5 kHz | 127.2 s | 140.5 s |
| Native 5.048 | 113.5 s | 106.9–113.6 s | 165.3 kHz | 118.3 s | 130.8 s |
| Native 5.048, PGO | 101.2 s | 100.6–105.8 s | 185.3 kHz | 105.6 s | 117.9 s |
| Chromium worker | 170.2 s | 164.0–171.2 s | 110.1 kHz | 176.9 s | 194.0 s |
| Chromium UI at Max | 191.8 s | 190.7–195.0 s | 97.7 kHz | 199.9 s | 221.3 s |
| CPU-only Chromium UI at Max | 70.4 s | 70.1–75.3 s | 104.4 kHz | 76.4 s | 82.1 s |

The initial row uses the previous board executable on the same host
during this series. With Verilator 5.048 and profile-guided optimization
(PGO), the same 18.75 million clocks took **101.2 seconds** instead of
**130.0 seconds**. That is **1.28×** the throughput. PGO alone improved
throughput **1.10×** with 5.032 and **1.12×** with 5.048. Builds and
profile training are excluded. The native console compiles out the map
counters. The two unprofiled 5.032 builds had overlapping time ranges.
The VM lost 13–31 seconds of CPU time per boot to host scheduling.
Those delays are included in the table.

All 15 native boots and three production worker boots matched the
original guest measurements at all eight milestones. At the prompt the
floppy had delivered 298 sectors, DMA had written 152,576 bytes and the
CPU had acknowledged 134 floppy interrupts and two keyboard interrupts.
The VGA controller had produced 43 frames. After both commands the
screen checksum matched at 21.65 million clocks.

From local page navigation, median time to the visible prompt was
**192.7 seconds** in the [full system](../../../bench/results/ao486-system.png)
and **71.1 seconds** in the [CPU-only demo](../../../bench/results/ao486-cpu.png).
The CPU-only machine runs a shorter BIOS path with compiled host devices.
The worker and UI also use different batch sizes, so their timing gap
includes scheduling, display updates and input handling.

At the full-board prompt, 15 of the 18 blocks had recorded activity in
all three trials. Both UARTs had 11 port accesses. The BIOS had probed
the two IDE controllers 21 and 20 times even though no drives were
attached. Joystick, sound and MIDI stayed idle through both commands.
The [device test](../../../test/components/ao486/system_activity.test.ts)
boots a small ROM that reads all 14 port groups in one batch, including
those three devices. It checks all 18 counters in the resulting snapshot.

### Effect of the startup key

One additional cold boot per target disabled the automatic key. The
browser UI times in this table include navigation to the local server.

| Target | Automatic key, median of 3 | Full wait, 1 run | Time saved |
| --- | ---: | ---: | ---: |
| Native full board, 5.048 with PGO | 101.2 s | 410.7 s | 309.6 s |
| Full-board Chromium worker | 170.2 s | 646.0 s | 475.7 s |
| Full-board Chromium UI | 192.7 s | 730.8 s | 538.1 s |
| CPU-only Chromium UI | 71.1 s | 85.6 s | 14.5 s |

Without a key, the full board waited for 37 timer ticks and received
zero keyboard interrupts before the prompt. The automatic key reduced
the clock count from 77.98 million to 18.75 million, saving **59.23
million clocks (76%)**. The native and worker results matched at all
eight checkpoints with each setting. The prompt and command responses
produced the same VGA checksums with and without the key. The CPU-only
guest needed about 9.26 million clocks with the full wait and 7.35
million with the key, as observed in the browser.

### Cost of collecting activity

Three pairs of boots compared the
[previous module](https://github.com/circtio/circt-web/blob/cdc1f4e527adc5774729c5d75682ac1739dc721f/assets/pkg/ao486_system.wasm)
with the instrumented WebAssembly module. Both ran in one Chromium
page with alternating execution order. Only the time inside `runner_run`
was counted. The physical PC and VGA checksum agreed at all 93 samples
in each pair, including the eight native milestones. The 18 device
totals at each milestone also agreed across all instrumented boots.

Time to the prompt changed by +2.4%, −1.7% and −0.9% across pairs.
There was no consistent slowdown in this sample. These measurements
exclude rendering, worker messaging and reading the counters.

The [paired trial data](../../../bench/results/ao486-system-activity.json)
includes timings, device totals, guest checkpoints, tool versions and
binary hashes. The [earlier measurements](../../../bench/results/ao486-system.json)
used the previous module on a different run of the VM. Use the paired
trials above to compare modules under similar host load.
