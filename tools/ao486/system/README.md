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
Only that legacy runner uses the host peripheral and BIOS patches.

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

```sh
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
