# CIRCT web simulator

This Bun project provides the browser application, simulation workers,
checks for packaged assets and production bundle. It consumes the
[visualizer](https://github.com/circtio/circt-visualizer) from a sibling checkout.

## Simulator controls

Click the current project name to open **Projects**. Search by name, model
number or demo. Choose a result to load it, or use the arrow keys and
**Enter**. Outside a text field or terminal, press `Ctrl+K` (`⌘K` on a Mac)
or `/` to focus the search. Open **Demos** to start a bundled example.
Choose **Hardware archive** to try
[historical systems](#historical-systems) while keeping your project open.

In the full simulator, bundled machines start with **Verilator** and **Max** speed. A demo
starts running when it loads. A paused machine waits for **Run** or **Step**.
Use the speed selector or add `&speed=slow` or `&speed=normal` to a demo link
to slow down. **Custom design** uses the interpreter for uploaded plans.

The **System** view puts the running display next to a map of the hardware.
Click the display to type. On a serial console or in DOS, you can compose a
command and choose **Send line**. On the Game Boy, use the on-screen
buttons or keyboard shortcuts. For generic IR, the display lists up to
32 inputs and 32 outputs. The map prefers wider data ports and an
internal register when the model exposes one.

- **Run**, **Pause**, **Step** and **Reset** stay available across views.
  **Slow** targets eight cycles per second, or one eighth of the Game Boy
  clock. **Normal** paces execution using the board and run batch. **Max**
  removes the pacing limit. The header reports the measured rate. Speed
  changes preserve the step size.
- Mix **Diagram**, **Schematic**, **Memory** and **Waveforms** in **System**.
  Show or hide **Controller**, **Display** and **Sound** separately. The
  available controls depend on the board. All panels share the same clock.
  The compact waveforms sample live values without starting a VCD recording.
- Select a device in the diagram to see the blocks inside it or the pins
  for a host-provided interface. Expand the diagram into **Hierarchy** or
  open its wiring in **Schematic**. Use **← System** on the pinned display
  to return, or **×** to dismiss the inset.
- **Activity** tracks changes over six seconds of running time. Each
  **System** block has its own chart. The full AO486 board reports device
  counters. **Hierarchy** shows charts on blocks with observable signals.
  Hover over a chart to see which signals it samples. **Schematic** marks
  active groups on the canvas and minimap when their outlines are visible.
  **Pause** freezes the history. **Reset** clears it. No trace is required.
  The memory strip shows changes to the visible screen page or sampled bus
  reads and writes. A dash means no value is available. A short pulse can
  fall between samples. Turn off **Activity** to stop collecting history.
- **Share** copies a link to a fresh simulation with the runner, view,
  speed, selected demo or block, visible System panels and display inset
  state. The link excludes code, stops, inputs, memory and recorded traces. **Presentation mode**
  hides side panels and requests fullscreen where available. Press
  **Escape** to exit.
- Open **Settings** with the gear beside **Terminal**, the button at the
  bottom of **Projects** or `Ctrl+,` (`⌘,` on a Mac). Choose a backend,
  clock, step size and theme. **Back to Projects** returns to your search.
  The browser remembers the layout and theme.
  **Runner signals and event log** expands below the system map.

### Demos and direct links

Append a query to the [simulator URL](https://circt.io/simulator/) or to a
local build. Choosing a demo starts a new run in the same tab.

| Query | What to watch |
| --- | --- |
| `?runner=apple2&demo=video` | Press a letter to change the colors of the lines drawn by the 6502. |
| `?runner=apple2&demo=keyboard` | Type to follow a character through the keyboard latch into screen RAM. |
| `?runner=cpu&demo=glider` | Follow the glider across the screen edges. The zoom joins the four corners. Choose **Full 80 × 24** to see the original text page. |
| `?runner=cpu&demo=mandelbrot&speed=max` | Watch the CPU8 compute a fractal one character at a time. |
| `?runner=mos6502&demo=cycles` | Follow the 6502 as it writes successive letters. |
| `?runner=gameboy&demo=lcd` | Hold Right to invert the scrolling skyline's palette. |
| `?runner=sparc64&demo=triangle` | Watch both cores draw a Sierpiński triangle in shared RAM. |
| `?runner=ao486&demo=dos` | Boot MS-DOS 6.22 on the full AO486 board. At `A:\>`, type `VER` and press Enter. |
| `?runner=ao486_cpu&demo=dos-cpu` | Boot the same DOS floppy on the AO486 CPU with host peripherals. |
| `?runner=riscv_pipeline&demo=pipeline` | Watch the five pipeline stages. At `Echo >`, send a line through the serial port. |
| `?runner=riscv&demo=xv6` | Wait for the xv6 shell and type `ls`. |
| `?runner=riscv_linux&demo=linux` | Follow Linux boot messages on the serial console. Booting can take many minutes. |

For example, `?runner=apple2&demo=video&view=schematic&focus=display`
opens the video module. Use `?runner=generic&view=system` for the bundled
IR sample. A local IR file remains on the original machine.

To open the full 486 with only its display, diagram and memory, use
`?runner=ao486&demo=dos&panels=display,diagram,memory`. The other panel
names are `controller`, `sound`, `schematic` and `waveforms`. Use
`?runner=ao486&view=hierarchy` for a block diagram without the board
controls. Earlier `view=components` links still work.

The Verilator RISC-V boards expose settled instruction and data inputs
after a batch. The single-stage Arcilator model releases these inputs before
the sample, so its live display shows a dash for those values. On Apple II,
Verilator retains the keyboard latch acknowledgment even if it occurs
between two display updates.

### AO486 floppy boot

Open **Demos → Booting MS-DOS** or use `?runner=ao486&demo=dos` on
this build. The simulator automatically loads the two BIOS ROMs and
read-only 1.44 MB floppy and starts at **Max**. Allow several minutes
for a cold boot. Watch the DDR requests and VGA frames during POST, then
follow the disk reads, DMA transfers and interrupts. At the final `A:\>`
prompt, type `VER` and press Enter or use **Send line**. **Reset** starts
the same board from reset with the disk mounted.

The default board runs the MiSTer [system.v](https://github.com/MiSTer-devel/ao486_MiSTer/blob/7429fac61c51356d88a1caed49d079f7ce439479/rtl/system.v)
with the CPU, caches, PC chipset and peripherals in HDL. The display reads
the VGA controller's 80 × 25 text and attribute planes. The memory view
shows read-only external RAM, which can lag cached CPU writes.

Choose **AO486 · Full system** in **Projects** or open
`?runner=ao486_system`. Click a block on the system map to see which
hardware events it counts. The map tracks all 17 components in
`system.v` plus the external DDR interface. For example, DMA counts
register accesses and bytes written to memory. An idle device can
stay at zero throughout boot.

Choose **AO486 · CPU only** or open `?runner=ao486_cpu` to run the CPU
and host I/O in WebAssembly batches with BIOS patches that shorten POST.
Older `?runner=ao486&board=cpu` links still select this model. Both
boards automatically mount the same DOS floppy.

DOS checks for startup keys after reading `CONFIG.SYS`. The simulator
sends one Backspace at that point unless you have already typed. The
automatic key appears in the keyboard count. Append `&startupKey=off`
to either board's link to let the whole timer interval elapse.

The build uses `rom/boot0.rom`, `rom/boot1.rom` and `bin/msdos622_boot.img`
from the workspace’s [AO486 software](https://github.com/circtio/circt-workspace/tree/2955f0cee99118559d8b091dca342403f3cd1bb8/examples/ao486/software).
A standalone build fetches the pinned files at build time. For offline
builds, set `CIRCT_WORKSPACE_ROOT` to a local checkout. The build and
browser validate file sizes and SHA-256 digests. Other runners never
request the files.

See the [system.v build and benchmarks](tools/ao486/system/README.md)
for native Verilator, WebAssembly regeneration and the exact simulation
boundary. The [source archive](assets/ao486/system_source.tar.gz) and
[license notices](assets/ao486/system_licenses/NOTICE.txt) accompany
the model. With Bun dependencies and Playwright Chromium installed, test
a full boot, `VER`, `ECHO CIRCT`, pause, step and reset with

```sh
bun run build:prod
CIRCT_TEST_DOS_BOOT=1 RHDL_TEST_DIST_ONLY=1 RHDL_REQUIRE_CHROMIUM=1 bun test test/integration/ao486_dos.test.ts
```

Both desktop and browser boards compile the CPU from the workspace's
`examples/ao486/raised` Ruby files through FIRRTL, CIRCT and Verilator.
The full system pairs that CPU with the
[pinned MiSTer board](https://github.com/MiSTer-devel/ao486_MiSTer/tree/7429fac61c51356d88a1caed49d079f7ce439479).
The CPU-only build uses the C++ devices in
`examples/ao486/utilities/runners/pc*.hpp`. The
[CPU-only](assets/ao486/provenance.json) and
[full-system](assets/ao486/system_provenance.json) records identify the
same generated CPU and the inputs to their respective adapters.
Keep the [hardware license](assets/ao486/LICENSE) with the models.

Use the workspace's Ruby bundle and pinned CIRCT tools with Verilator
5.048 and Emscripten 4.0.12. The full system also requires Python 3.9+,
GHDL 5.0.1 and the workspace's `examples/ao486/reference` submodule.
From the web checkout, rebuild and verify both boards.

```sh
export CIRCT_WORKSPACE_ROOT=/absolute/path/to/circt-workspace
export BUNDLE_GEMFILE="$CIRCT_WORKSPACE_ROOT/Gemfile"
bundle exec ruby tools/ao486/build.rb "$CIRCT_WORKSPACE_ROOT"
bundle exec ruby tools/ao486/generate_bootstrap.rb "$CIRCT_WORKSPACE_ROOT" > app/components/ao486/boot_patches.ts
python3 tools/ao486/system/build.py --workspace "$CIRCT_WORKSPACE_ROOT" --wasm -j 2
bundle exec ruby tools/raised_board.rb "$CIRCT_WORKSPACE_ROOT" ao486 --fresh
```

The CPU-only startup patches come from `generate_bootstrap.rb`. The
full system starts from the unmodified BIOS. The `--fresh` check
regenerates FIRRTL, MLIR, SystemVerilog and the
CPU-only explorer hierarchy in a clean process. It checks both CPU
records and adapter inputs without changing the assets. Omit `--fresh`
for a static check using Ruby alone. To rebuild and compare every
full-system asset, run the Python command with `--check` in place of
`--wasm`.

### Processor and accelerator experiments

Open a runner to start paused, or use a demo link to start immediately.
Each model uses the exported hardware and a read-only board on a worker.
The selected workload is part of the module. Change the input in
**System** to reset the model and compare clock counts.

The public site uses a pinned workspace revision. To run the demos in
this checkout, follow [the standalone build](#test-the-web-ui-independently)
and serve `dist/` with `python3 -m http.server 8080 --bind 127.0.0.1 --directory dist`.
Open `http://127.0.0.1:8080/?runner=nvdla&demo=mnist` or select **Demos**.

| Demo | What to try |
| --- | --- |
| [T1 barrier](https://circt.io/simulator/?runner=sparc_t1&demo=barrier&speed=max) | Follow eight cores through Sun's 32-strand diagnostic. Pause and choose **Recorded run** to scrub an independent native trace. |
| [T2 strands](https://circt.io/simulator/?runner=sparc_t2&demo=strands) | Compare two strands in one scheduling group with one in each group, then try all eight. |
| [A2O multiplies](https://circt.io/simulator/?runner=a2o&demo=chains) | Compare a dependency chain with four independent products. Check the completion span and the total separately. |
| [BOOM pixels](https://circt.io/simulator/?runner=boom&demo=pixels) | Reorder 16 lit and 16 dark pixels. Count recoveries while the RV64 program produces the same two mailbox writes. |
| [NVDLA digit recognition](https://circt.io/simulator/?runner=nvdla&demo=mnist) | Draw a digit or choose an MNIST sample. Inspect four layers of feature maps and ten signed scores from the final convolution. |
| [NVDLA filters](https://circt.io/simulator/?runner=nvdla&demo=filters) | Select an output pixel to compare a 3 × 3 sum with the signed INT8 byte written to AXI memory. |

Use **Assembly**, **CNN code** or **Layer code** for the workload. **Model source**
downloads the editable hardware, exported RTL, board code, notices and
build inputs. The [rebuild guide](tools/processors/README.md) describes
source verification, browser tests and the archived input formats.

### Historical systems

Open **Projects → Hardware archive** to run twelve Verilator models.
Append `#archive/<id>` to the simulator URL to go straight to a machine,
such as the [HP-35](https://circt.io/simulator/#archive/hp35) or
[Altair 8800](https://circt.io/simulator/#archive/altair8800).
Pause and step through a few board clocks, then choose **Open in simulator**
to inspect the same state in **System**. While previewing another machine,
press **Escape** to return to the project you left.

For a fresh run, select a card in **Demos → Historic**. **Game ROMs** shows
the four open images for Atari 2600, Amiga, PlayStation and Super Nintendo.
Use `?runner=snes&demo=grove` to start Firefly Grove directly. Select the
display for arrow keys, Z or Space for B and Enter for Start.

**Normal** paces the Atari 2600, Apollo, PDP-1, Intel 4004, Yamaha YM2151,
HP-35 and Altair 8800 against their own board clocks. In the archive, this
setting is called **Original** on those seven boards. **Max** runs without
that limit. A slow host can fall behind. **Step** still advances one board
tick by default. Atari sends each completed picture to System while running.

After `bun run build:prod`, run `bun run bench:historical` with Playwright
Chromium installed. Append runner IDs to select designs. For example,
`HISTORIC_SPEED=normal HISTORIC_MS=8000 bun run bench:historical atari2600`
measures hardware and canvas FPS separately. All four gaming systems
report both rates. The PlayStation counter measures GPU display-start
commands, so its unit is updates per second. Several updates can occur
within a single refresh. Use a longer sample on slow boards so the interval
contains several complete pictures. The default is Max in System with
a one-second warmup and five-second sample. Set `HISTORIC_VIEW=archive`
to measure the live preview with another project paused. Finite 4004 and
YM2151 programs report worker round trips for one run and three replays.

**Open ROM** accepts flat Atari cartridges, ROM-only SNES LoROMs and
Amiga or PlayStation boot images. The active file lives in the worker.
Reset retains it, Eject restores the bundled image, and links omit local
data. See [controls and supported formats](https://github.com/circtio/circt-docs/blob/main/docs/public/reference/historical-systems.md).
For native parity tests, source archives and regeneration see the
[workspace build guide](https://github.com/circtio/circt-workspace/tree/main/examples/common/retro).

### SPARC64 and five-stage RISC-V

**Two cores, one triangle** runs a bare-metal SPARCV9 program. Each bit at
`$2000–$2FFF` represents one pixel in a 256 × 128 Sierpiński triangle. Core 0
writes even rows and core 1 writes odd rows. A row appears only after all
four words are written and the guest publishes its count. The display
colors the two cores' pixels cyan and purple. Both verify their row checksums
before core 0 writes 128 to the mailbox and signals completion on clock
94,039. Choose **Run** to replay or **Reset** to clear the framebuffer.
Older `demo=squares` links start this program too.

The W1 demo runs the two cores and Wishbone bridge in the S1 subsystem.
Its top module is `s1_top` from `examples/sparc64/raised/s1_top` in the
workspace. The full FPGA board and its vendor peripherals are outside
the simulation. The [build record](assets/sparc64/provenance.json)
identifies the Ruby, FIRRTL, MLIR and SystemVerilog used for this model.
This is a cycle simulation. Its source manifest records how the cluster
clock propagates without the physical delay in the original HDL.

The [model](assets/sparc64/NOTICE) is distributed under
[GPLv2](assets/sparc64/COPYING). **Model source** in the display header
downloads its [complete source archive](assets/sparc64/source.tar.gz),
including the editable Ruby, patched input HDL, generated SystemVerilog
and C++ adapter. Extract it and follow `BUILD.txt` to compile the standalone
WebAssembly module with Verilator and Emscripten. The archive also
describes how to edit and recompile the Ruby using the workspace.
Each modified reference file has a dated comment. See `BUILD.txt` to
verify the staged bytes against the original import manifest.

The hierarchy includes both cores down to the integer register file and
its multiplexers. Repeated instances share their module source. The activity
strip follows the framebuffer and counts acknowledged Wishbone transfers.

**Inside a five-stage CPU** runs the RV32 pipeline on its own Verilator
model. The IR interpreter is also available. Choose **Slow** to follow
instructions through the five stages,
including stalls, branch redirects and register forwarding. The bundled
UART program uses 32-bit instructions. The Memory and Writeback addresses
are recovered from its saved next addresses by subtracting four bytes.

The RV32 pipeline uses the compiler and examples pinned by the workspace.
`bundle exec rake web:verify` checks the execution model, hierarchy,
schematic, Ruby and Verilog sources and simulator ID against a fresh
compilation. It also checks the Verilator build inputs and binary hash.
To run just this check from the web checkout, use
`ruby tools/rv32_pipeline/generate.rb "$CIRCT_WORKSPACE_ROOT" --check`.
It leaves the UART guest unchanged.

To regenerate both boards, install the workspace Ruby bundle, pinned CIRCT
tools, SPARCV9 and RISC-V LLVM 19 toolchains, Verilator 5.048 and Emscripten
4.0.12. Ensure `llvm-mc --version` lists the `riscv32` and `sparcv9`
targets. The copy bundled with CIRCT may lack these targets.
Initialize `examples/sparc64/reference` in the workspace to include
the original HDL and patches in the archive. Run these commands from the
web checkout.

```sh
out=$(mktemp -d)
export BUNDLE_GEMFILE="$CIRCT_WORKSPACE_ROOT/Gemfile"
bundle exec ruby tools/sparc64/build.rb "$CIRCT_WORKSPACE_ROOT" "$out/w1"
bundle exec ruby tools/sparc64/firmware.rb "$CIRCT_WORKSPACE_ROOT" "$out/guest"
python3 tools/sparc64/package.py "$out/w1" "$out/guest"
bundle exec ruby tools/rv32_pipeline/generate.rb "$CIRCT_WORKSPACE_ROOT"
```

To verify just AO486 and SPARC64 without a reference checkout or a
WASM toolchain, run
`bundle exec ruby tools/raised_board.rb "$CIRCT_WORKSPACE_ROOT" ao486 sparc64 --fresh`.
This recompiles the tracked Ruby and regenerates the explorer hierarchies,
pin tables and C++ wrappers. The check covers the adapters, Verilator
build settings and compatibility code as well as the RTL. Omit `--fresh`
to compare just the source files, build inputs and shipped pin tables
without invoking CIRCT. Rebuild the affected board after an ABI change.

### Run your own program

1. Open `?runner=apple2&view=editor`. **Editor** starts with a 6502
   example. Change the message, choose **Build .bin** or press Ctrl/⌘+Enter,
   then choose **Load into memory**. The machine starts paused.
2. Click the line number for `sta $0400,x` or press **F9** on that line.
   Choose **Run**. Run again to reach the next write. Open **System**
   between stops to watch the text page change. Select the stop notice
   to return to the matching line.
3. Toggle **Follow source** to scroll with the instruction address. It
   leaves the insertion point and **Memory → Follow PC** alone. Click
   the current address to reveal the line once. Use **Clear stops** to
   run freely.
4. Choose **Next instruction** or press **F10** in the source to advance
   to the next mapped instruction. The main **Step** button still advances
   the clock. In **Memory**, turn on **Source** to compare a line with the
   bytes in memory.
5. The source filename, binary and JSON line map are downloadable. After
   editing, build and load again to bind source stops to the new bytes.
   Switching boards retains drafts in this page. Reloading the page loses them.

See [assembly syntax and origins](app/components/editor/assembler/README.md).
Each built-in machine has a starter program. The assembler supports a
single file of up to 64 KiB of **output**, subject to board limits. Loading
replaces the running software on that machine. The 486 runs 16-bit code
without DOS and both W1 cores run the same image. Choose
**Settings → Reload project** to return to the bundled software.
Generic IR has no target CPU.

Open **Terminal** from any view and enter `help` for simulator commands.
Try `status`, `step 1` and `status` to see the hardware advance. On a board
with a serial console, `terminal uart on` sends input to the guest. Press
**Ctrl+U** to return to the simulator prompt.

### Other views

With the tab bar focused, use **Left** or **Right** to switch views.
**Home** selects **System** and **End** selects **Editor**. Under
**Waveforms**, type part of a signal name to filter the suggestions.
Press **Enter** to add a watch or a value breakpoint. Open **Trace settings**
to start a recording and save VCD.

Open **Hierarchy** to browse blocks, ports and signals. On the full 486,
try **AO486 CPU → Pipeline → Execute → Shift**. **Source** opens a
definition or instantiation where a file exists. See
[hardware hierarchy](app/components/explorer/HIERARCHY.md) for source
languages, search and navigation.

In **Schematic**, **Group outlines** reveals the **System component** and
**Microarchitecture** boundaries around the circuits. Toggle each layer
separately. The wires, layout, selection, zoom and minimap stay in place.
Search for a signal or module, then choose **Find**.
Select a wire or a routed name in **Live Signals** to inspect its width
and current value. Wire activity updates even with tracing off. With
the canvas focused, arrows pan, `+` and `-` zoom, `F` fits the diagram
and `0` restores the initial view. **Enter** opens a selected child
module and **Escape** clears the selection. See the
[schematic controls](https://github.com/circtio/circt-docs/blob/main/docs/web_simulator.md#schematic-renderer)
for pointer and touch navigation.

## Test the web UI independently

Install [Bun](https://bun.sh/) and check out both repositories under the
same parent directory.

```sh
git clone https://github.com/circtio/circt-visualizer.git
git clone https://github.com/circtio/circt-web.git
cd circt-web
bun install --frozen-lockfile
bun run typecheck
bun run test:short
bun run build:prod
```

These commands exercise the browser code, check the shipped simulator
binaries in unit tests and bundle the app and workers. Repeat the frozen
install after editing the visualizer. This build includes the twelve archive
machines, AO486, SPARC64, the RV32 pipeline and five fixed hardware experiments.
**Projects** and **Demos** list the designs included in the build. Without
the workspace's generated Apple II and CPU8 files, the simulator and the
custom IR editor both start with the RV32 pipeline.
When default media are missing at build time, the Apple II, MOS 6502 and
Game Boy runners use the built-in video, counter and LCD programs respectively.
The LCD demo uses minimal boot firmware. Some local cartridges need the full
DMG boot ROM. Complete builds keep the normal programs and checkpoints.

The standalone CI workflow opens the assembly editor without Ruby and
runs the AO486 disk and BIOS checks, the SPARC64 dual-core guest and the
five-stage RISC-V demo and the fixed hardware experiments in Chromium on pull requests and import branches.
On `main` and manual runs it also types commands at the DOS prompt. The
workspace workflow recompiles the Ruby designs and checks the shipped
model IDs against the pinned compiler and example revisions.

## Build and run the complete simulator

The browser runs the packaged WebAssembly without a local compiler.
Regenerating the Verilator models requires [5.048](tools/verilator.version).
Run `bundle exec rake deps:verilator` from the workspace root and follow the
printed PATH instructions. The SDK and this project check the compiler and
runtime headers. `bun run verify:bundle` also checks the version embedded in
all 14 Verilator binaries. The xv6 and Linux presets share the same core.
The five-stage RISC-V processor has a separate build.

The [workspace](https://github.com/circtio/circt-workspace) pins the compiler,
hardware examples and web projects as submodules. Follow its setup
instructions and the [web simulator guide](https://github.com/circtio/circt-docs/blob/main/docs/contributing/tools-web.md)
for the pinned CIRCT tools. Run these commands from the workspace root.

```sh
bundle exec rake web:check
(cd packages/circt-web && bun run verify:bundle)
bundle exec rake web:start
```

The `web:check` task checks the committed binaries against newly compiled
designs, generates fixtures and builds `packages/circt-web/dist/`. The
bundle verifier checks the entry point, workers, default inputs, execution
plans, checkpoints and WASM.

The [desktop app](https://github.com/circtio/circt-desktop) uses this
same verified bundle. For interactive Ruby simulation in a local IRB
session, install `circt-sim-ruby` and run `irb -rcirct/sim/ruby`.

### Refresh widget source links

Widget probes link to the exact commits of `circt-rb` and
`circt-rb-examples` checked out beside this repository. When only
those revisions change, run the following from the workspace root.
These commands require Ruby and Git. They leave the simulator binaries
and execution plans untouched.

```sh
ruby web/tools/widget_probes.rb --write
ruby web/tools/widget_probes.rb --check
```

Review the diff in `web/widgets/models/probes.json`. If any hardware
changed, also rebuild the models and run the full checks below.

### Refresh models after changing the compiler

Runner descriptors and the build stamp identify the Ruby frontend's
`circt.construction.v2` build through FIRRTL. Refresh the descriptors and
binaries together. Both are checked when verifying the desktop bundle.

The Rust runtime includes the hashes of its lowering sources in each model
ID. A source change can therefore invalidate a binary, widget or saved Game
Boy state even when the compiled circuit is unchanged. Use the workspace's
Rust toolchain with the `wasm32-unknown-unknown` target, Emscripten, Verilator
and LLVM tools described above. For the browser models, use the `clang`
and `wasm-ld` bundled with Emscripten 4.0.12. A system Clang can produce
different Arcilator binaries. From the workspace root, rebuild the models
and replay the cartridge to capture states for each backend.

```sh
bundle exec rake web:build web:generate
bundle exec ruby web/tools/rv32_pipeline/generate.rb "$PWD"
for backend in compiler arcilator verilator; do
  bun web/tools/generate_gameboy_checkpoints.ts "$backend"
done
bundle exec ruby web/tools/compile_widgets.rb
bundle exec rake web:check
bundle exec ruby web/tools/compile_widgets.rb --check
(cd packages/circt-web && bun run verify:bundle)
```

The checkpoint generator verifies the display, program counter and saved
state at the title, menu and first level. The widget compiler links probes
to the checked-out commits of `circt-rb` and `circt-rb-examples`. Review and
commit the generated model files, presets, checkpoints and build stamp
together. AO486 and SPARC64 use the separate board build commands above.

### Run the browser checks

Use `bun run test:med` here for Chromium coverage with available fixtures.
`bun run test:full` requires all optional fixtures in both the source and
production bundle. See the [test levels](https://github.com/circtio/circt-docs/blob/main/docs/contributing/tools-web.md#browser-tests)
for the required browser install and asset generation.

The full suite opens every hardware preset in **Schematic**, runs the machine
and compares both the group outlines and minimap against their paused state.
To check just this matrix on a production bundle, run

```sh
RHDL_TEST_DIST_ONLY=1 RHDL_REQUIRE_CHROMIUM=1 bun test test/integration/schematic_activity.test.ts
```

For a full Verilator boot check after building the bundle, run the following
command. It boots xv6 and Linux at the default speed in Chromium, sends
`echo 42` through each serial console and checks the response and activity.
Allow several minutes per guest.

```sh
CIRCT_TEST_RISCV_BOOT=1 RHDL_TEST_DIST_ONLY=1 RHDL_REQUIRE_CHROMIUM=1 bun test test/integration/riscv_verilator_boot.test.ts
```

After a production build, run `bun run bench:overview` to compare activity
off and on in Chromium at **Max** using **Verilator** for the six generated
presets, the five-stage pipeline and W1 with tracing off. Each W1 trial starts from reset to fit
inside its finite run. Use `bun run bench:overview 2000 1000 4 dos dos-cpu`
to compare activity sampling during the two 486 boots. The full-board
check also bounds the activity history of each of its 18 devices.
The benchmark reports
median throughput, main-thread time and paired differences, and checks
the bounds on history and DOM size. For a quick two-board check, use
`bun run bench:overview 500 300 1 glider lcd` (sample milliseconds,
warmup milliseconds, pairs and demo IDs).

Tools that read board software or write documentation look for the
workspace two levels above this package. Set `CIRCT_WORKSPACE_ROOT` to
the workspace's absolute path to run them from another checkout. The
`desktop/` link points to the optional `../circt-desktop` sibling.

### Compare Verilator releases

See the [paired browser results](bench/results/verilator-5-048.md) for measurements and limitations.
Start from a production build and install Playwright Chromium. Copy the
previous release’s six WASM files and its matching Game Boy checkpoint into
one directory. These commands use the last 5.032 build.

```sh
previous=$(mktemp -d)
base=a3271a0c7ef72c00d7c5067fd2e6e7f007e56e37
for model in apple2_verilator riscv_verilator gameboy_verilator sparc64_verilator ao486_verilator ao486_system; do
  git show "$base:assets/pkg/$model.wasm" > "$previous/$model.wasm"
done
git show "$base:assets/fixtures/gameboy/roms/pop.verilator.checkpoints" > "$previous/pop.verilator.checkpoints"
bun run bench:verilator "$previous" sparc64 apple2 riscv riscv_linux gameboy
bun run bench:verilator "$previous" --boot ao486_cpu ao486
```

The benchmark uses the same browser adapters and guest media with both
versions. It alternates which version runs first and checks pins and output
after every batch. Each JSON line reports the elapsed milliseconds for the
previous and current build, in that order. Time covers advancing the machine.
Loading, rendering and comparing snapshots are outside the timed region.
The DOS runs check the prompt, `VER` and `ECHO CIRCT` at fixed clock counts.
Omit `--boot` for a shorter DOS comparison.

## Embeddable widgets

The [embed builder](https://circt.io/docs/tools/embedding#configure-an-embed)
generates markup for a compiled model, preset and initial inputs.
Load the module once per page. Each
`circt-widget` runs in its own worker. The [blog](https://circt.io/blog/)
pairs these models with local Ruby tests.

```html
<script type="module" src="https://circt.io/embed/v1/embed.js"></script>
<circt-widget demo="alu" view="inspect" inputs="a=127,b=1"></circt-widget>
<circt-widget demo="apple2" view="inspect" preset="keyboard"></circt-widget>
```

A host that only accepts an iframe can use a fixed height and omit the
module. The **iframe** option in each widget provides a suggested height.

```html
<iframe title="Full adder simulator" loading="lazy" width="100%" height="650"
  style="border:0" allow="clipboard-write"
  src="https://circt.io/embed/v1/index.html?demo=adder"></iframe>
```

### Configure a widget

`demo` selects a model. The default `compact` view provides the model's
input and simulation controls. `view="inspect"` links the schematic to
three inspection views.

- **Waveforms** plots measured pins from the compiled model. Use **Probe**
  or select a waveform. Direct probe buttons on values such as CPU8's
  accumulator select that pin at the live sample. **Ruby** opens its source.
- **Trace** lists the measured values by clock, read, input vector or LCD
  dot. **Mark** retains a comparison point. **Live** follows the latest sample.
- **Tests** runs the [built-in cases](widgets/checks.ts) automatically the
  first time it opens. **Run tests** or `runTests()` repeats the checks on a
  fresh model in a separate worker. The current inputs, state and trace
  stay intact. The results list failed checks first.

Use **Check** in Waveforms or Trace to compare a pin at the cursor with
an unsigned decimal, hexadecimal (`0x`) or binary (`0b`) value. On clocked
models, **Run until** starts at the next observation and stops on a match,
a halt or the 64-sample limit. The Game Boy `cutaway` view shows the
handheld with a live LCD. It requires the media build and a blank preset.

`preset` selects a named program. CPU8 has `hash` and `x`, MOS 6502 has
`absolute`, Apple II has `keyboard`, RISC-V has `registers` and `store`,
and Game Boy has `fetch`, `stop` and `stripes`. `inputs` sets initial
decimal pin values separated by commas. CPU8 display programs have fixed
operands. Invalid configurations fail as a unit. Use the same fields as
query parameters on an iframe. See the [catalog](https://circt.io/embed/v1/catalog.json)
for presets and supported inputs with minimum, maximum and initial values.
`options.js` exports `catalog`, `validOptions`, `parseInputs`, `frameHeight`
and `embedCode` for tools that generate markup.

### Embed a program at a named checkpoint

Each [book](widgets/books) supplies a complete program image, initial
inputs, named execution points, probe lists and expected observations.
Choose a `demo` and `preset` together. Each `programs` entry in the catalog
describes one experiment, its `inputs`, `unit`, time limits and
`checkpoints`. Controls with `choices` accept the numeric IDs in that list.

| Demo | Preset | Checkpoint | Measurement |
| --- | --- | --- | --- |
| cpu | wrap | sum | Clock 3, address addition into the 16-bit PC |
| cpu | checksum | store | Clock 32, write a check byte to RAM |
| mos6502 | checksum | indexed | Clock 23, indexed read across a page boundary |
| apple2 | echo | write | Master tick 564, indexed store to text memory |
| gameboy | palette | joypad | Dot 66115, CPU reads the direction row |
| riscv | echo | transmit | Clock 14, byte store to the UART |

```html
<circt-widget demo="riscv" preset="echo" view="inspect"
  checkpoint="transmit" inputs="byte=0"></circt-widget>
```

The worker boots the program and runs the compiled model to the requested
time. Here, the UART receives a zero byte. **Step** to clock 15 and
verify that the TX count increases to one. **Back** replays to the
preceding clock. Editing an input also replays the program, preserving
the time up to the selected workload's limit. **Reset** starts the default
program at zero. **Restore** returns to the opening checkpoint, input
overrides and probes. Select **Embed** inside a running program to include
the current input values, checkpoint, time override (`tick`) and probes.
The last 64 samples can be inspected without replay. A captured frame or
trace is never used to create simulation state.

From a host, use `control('checkpoint', 'transmit')` to switch the selected
point, `control('seek', 15)` to change the live clock and `action('back')`
to step back. Use `action('restore')` to return to the opening experiment.
The independent test suite includes the selected checkpoint with its
reference inputs, plus the program's other test cases.

### Inspect a schematic at a specific clock

Click a wire or tab to its **Inspect** button and press Enter. The
**Probe** selector, waveform lane and **Ruby** source link follow that
signal. A slash across a bus marks its width in bits. The readout shows
the probe ID, any different HDL net name and the value at the cursor.
A dashed wire and a dash in the trace indicate a missing measurement.
Use **Hex** or **Dec** to switch the display of buses wider than four bits.

In **Waveforms**, select a sample to inspect both its signal and time.
In **Trace**, select the clock in the first column, then a column heading
to change signals at that clock. The history slider moves one retained
sample at a time. **Previous change** and **Next change** find the nearest
different reading on the active pin. Selecting history pauses playback.
**Mark** holds a reference sample, **Clear** removes it and **Live** follows
the newest sample. Stepping resumes from the current machine state.

Where available, **Probes** opens **Schematic probes** and pauses playback.
For longer lists, filter by signal ID, description, HDL net or module name.
Changing the filter keeps all checked signals, including hidden matches.
Choose one to eight signals and select **Apply** to update the diagram,
waveform lanes and trace columns together. **Defaults** restores the
preset's selection in the dialog. Use **Apply** to save or **Cancel**
to discard changes. **Schematic** collapses the drawing independently.

**Embed** copies the selected probes and the highlighted signal into the
custom element or iframe. A fresh instance starts with the configured
inputs. Export the CSV separately to retain the current measurements.

```html
<circt-widget demo="cpu" view="inspect"
  probes="mem_addr,mem_write_en,mem_data_out"
  probe="mem_write_en"></circt-widget>
```

Use one to eight distinct IDs from the circuit's `probes` in the catalog,
in display order. `probe` defaults to the first ID in a custom list.
Use `probe` alone for fixed diagrams such as the adder and counter.
For logic gates, select the gate by its output, for example `probe="or_out"`.
These options require Inspect view. An unknown signal or a highlight
outside the specified list rejects the configuration.

The drawing depends on the hardware.

- `gates` draws the selected Boolean gate. In `adder`, probe either AND
  gate and the final OR gate to distinguish generated and propagated
  carry. **Truth table** selects input vectors and **Circuit** returns
  to the gate drawing.
- `counter`, `register`, `ram` and `alu` use component symbols. A triangle
  marks the rising clock edge on the first three. The four-bit counter
  feeds Q through an incrementer back to D. Its `count` probe reads Q.
- Processor and board views show one representative connection per
  selected signal. CPU8's `acc_out` runs from `acc.q` to `alu.a`.
  The Apple II probe `byte` reads the eight-bit net `d` driven by
  `cpu.do_out`. MOS 6502 `addr` and `nextAddr` sample the same address
  bus before and after the edge. Use probe IDs in host commands.

### Drive a widget from your page

Subscribe to events on the custom element. The methods below return before
the worker responds. At startup, the element queues up to 32 commands,
keeping the most recent. `ready` signals that the first sample is available.

| Method | Behavior and events |
| --- | --- |
| `action(name)` | Issue `step`, `run`, `pause` or `reset` on a clocked model. `sample` reports live `pins`, `ticks`, `running` and an optional `gate` in `event.detail`. |
| `control(name, value)` | Drive a model input. In Inspect view, `probe` selects a pin by ID. `cursor` selects a retained row, starting at zero for the oldest, or `-1` for live data. The `inspect` event reports `signal`, `pins`, `ticks`, `unit`, `index`, `live` and the optional comma-separated `probes` list. |
| `runUntil(signal, expected)` | Set a one-shot value breakpoint on a clocked model in Inspect view. Supply an unsigned integer that fits the pin. Inspect the next stopped `sample` to verify the value and time. |
| `requestTrace()` | In Inspect view, emit a `trace` event immediately and after each subsequent sample. Its detail contains `unit` and up to 64 `rows` with `ticks` and `pins`. |
| `runTests()` | Run the preset's regression suite. `testresult` reports `passed`, `total` and `results`. Each row includes `label`, `signal`, `ticks`, `expected` and `actual`. A worker error emits `testerror` with a `message`. |
| `compareFrames()` | On the default Game Boy model with media, replay frames 801–831 from the same checkpoint with and without Right held. Each `frames` event reports `offset`, `frame`, `ticks` and two 160 × 144 pixel arrays, `neutral` and `right`. Listen for `frameerror` on failure. |

For a reproducible [CPU8 store](https://circt.io/docs/showcase/8bit-cpu), use
`demo="cpu" view="inspect"`. Subscribe to `trace` and `sample`, call
`requestTrace()` and then `runUntil('mem_addr', 15)`. The default program
asserts `mem_write_en` at clock 18 with `mem_data_out = 8`. At clock 19
the RAM byte at address 15 changes to 8. The `sample` event exposes
that byte in `pins.result`. `runTests()` also checks a zero store, where
the write strobe is the only evidence of a write to initially empty RAM.

Selecting a historical row pauses playback and leaves hardware state
intact. Use `ticks` to compare observations. Consecutive rows can span
multiple clocks. **CSV** exports the current view.

- In **Waveforms** or **Trace**, `circt-<demo>-trace.csv` contains sample
  times and available probes, including those outside the visible set.
  A blank cell means the pin was unavailable.
- In **Tests**, `circt-<demo>-tests.csv` contains one row per assertion.
  A clocked CPU uses `case,clock,signal,expected,actual,passed`. The second
  column uses the model's time unit.

The [embedding guide](https://circt.io/docs/tools/embedding)
includes a Ruby trace check.

| Demo | Inputs and operations | Example sampled pins |
| --- | --- | --- |
| `adder` | Set `a`, `b` and `cin` to 0 or 1. Probe sum and carry for all eight vectors. | `sum`, `cout`, `propagate_bit` |
| `gates` | Change `a`, `b` or `gate` (and, or, xor, not, nand, nor). | `and_out`, `xor_out`, `not_out` |
| `counter` | Step one rising edge or reset to zero. | `count` |
| `register` | Set `d`, `en` and `rst`, then clock a new byte in or hold it. | `q`, `en` |
| `alu` | Set byte operands, `cin` and `op` (0–15). Compare carry with signed overflow. | `result`, `cout`, `overflow` |
| `ram` | Set `addr` and `din` to bytes. Step with `we` asserted to write. | `dout`, `we` |
| `pipeline` | Change `example` (0–4) to exercise forwarding, a load-use dependency, redirection and x0. | `forward_a`, `stall`, `flush_if_id` |
| `cpu` | Set `lhs` and `rhs` to bytes. Step one instruction. | `pc_out`, `acc_out`, `mem_write_en` |
| `mos6502` | Set `pointer` to 254 or 255. Change any of `m12fe`, `m12ff`, `m1200` and `m1300` and `seek` to replay a bus read. | `addr`, `data`, `pc` |
| `apple2` | Set `address` (0x400–0x7ff) or `byte` (0xa0–0xdf). Step to the next store. | `addr`, `byte`, `we` |
| `riscv` | Set `example` to 0 or 1 for a complete signed or unsigned run, or set `bit13` and `seek` to a clock edge. | `debug_pc`, `branch_taken`, `pc_next` |
| `gameboy` | Set `scene` to title, menu or level1. Use `tap` with a button name. Step one LCD frame. | `debug_pc`, `debug_ir`, `joystick` |

Widgets load lazily. Use `loading="eager"` for a widget at the top of a
page. Explicit input and step commands work offscreen, while automatic
clocks pause there. Keyboard input belongs to the focused handheld.
Removing a widget releases its worker. Changing `demo`, `view`, `preset`,
`checkpoint`, `tick`, `probes`, `probe` or `inputs` starts a fresh one.

### Build and test the embed directory

With the two sibling checkouts from the independent build above,
`bun run build:widgets` creates `dist/embed/v1/` for eleven designs plus
the self-contained Game Boy programs. The default Game Boy
checkpoint and cutaway need additional media. Serve the whole directory over HTTPS or
localhost, preserving all relative paths. A separate origin needs CORS
for the module and permission to load the publisher in a frame. Restrict
frame and script sources in your page policy to publishers you trust.
The frame checks message source and origin. The worker verifies model and
binary digests before running. Each build uses local Wasm and compiled
designs, so readers need neither Ruby nor compiler tools.

Run `bun test test/components/widgets/checks.test.ts` to verify the built-in
cases for every demo and preset against the compiled models. Only the
checkpoint test is skipped when the optional Game Boy media are missing.
After a media-free build, run `bunx playwright install chromium --only-shell`
and `bun run test:widgets:standalone` to check every preset and verify that
cartridge assets were excluded.

`bun test test/components/widgets/programs.test.ts` boots all 56
checkpoints and exercises each board's alternate inputs and replay checks.
For the complete 80 × 24 CPU8 render, run
`bun widgets/books/cpu8/test.ts --frame`. Each `program.rb --image` writes
the input image for its adapter. The workspace's `compile_widgets.rb --check`
compares all six generated images and the model and probe files.

For the complete build, start from the pinned workspace root. Use only
media you are entitled to run and distribute. The optional `--roms`
directory must contain the matching cartridge and boot firmware for
the bundled checkpoints.

```sh
bundle exec rake web:check
bundle exec ruby web/tools/compile_widgets.rb --check
cd packages/circt-web
bun run verify:bundle
bun run build:widgets --roms ../../examples/gameboy/software/roms
bunx playwright install chromium --only-shell
bun run test:widgets
```

The small designs in [widgets/rtl](widgets/rtl) compile through CIRCT.
The register, ALU, RAM and pipeline use the Ruby component and example
libraries. [Probe generation](tools/widget_probes.rb) resolves the pin
labels, widths and Ruby source anchors. [Route generation](tools/widget_schematics.rb)
maps probe IDs to HDL nets and verifies the endpoints and bus widths
against the design. `--check` compares both generated manifests with
`widgets/models/probes.json`, `widgets/models/probe_names.json` and
`widgets/models/schematics.json`.
CPU8, MOS 6502, RISC-V and Game Boy use the generated models from the
full simulator. Apple II uses the packaged Verilator runner. After changing a
design, regenerate the full simulator fixtures and run
`bundle exec ruby web/tools/compile_widgets.rb` from the workspace to
refresh the checked-in models. Run the check again before committing.
For a [coding agent task](https://circt.io/docs/tools/coding-agents),
include the demo, preset, inputs and first mismatched pin and timestamp.
Reproduce the failure in Ruby and rerun the [same checks](https://circt.io/docs/tools/verification)
after rebuilding the model.
