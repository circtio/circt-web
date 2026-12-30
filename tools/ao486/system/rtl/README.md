# Building the ao486 system RTL

[The parent directory](../) contains the shared host adapter, build driver,
probes, and native and browser entry points. Use that build for DOS runs.
This directory prepares the RTL consumed by both targets. It can also check
the hardware independently of the BIOS and disk.

## Sources and tools

Use [MiSTer-devel/ao486_MiSTer at 7429fac](https://github.com/MiSTer-devel/ao486_MiSTer/tree/7429fac61c51356d88a1caed49d079f7ce439479).
The full commit is `7429fac61c51356d88a1caed49d079f7ce439479`. The workspace
normally has it at `examples/ao486/reference`. From the circt-web repository
root, set `CIRCT_WORKSPACE_ROOT` to your circt-workspace checkout. If needed,
initialize the submodule with

```sh
git -C "$CIRCT_WORKSPACE_ROOT" submodule update --init examples/ao486/reference
```

Preparation needs the workspace Ruby bundle and CIRCT tools, Python
3.9 or newer and GHDL with Verilog synthesis output.
Set `GHDL` to an absolute executable path if GHDL is outside `PATH`. The checks
below also need Verilator, Make, and a C++ compiler with coroutine support.
They were tested with GHDL 5.0.1, Verilator 5.048, and GCC 14.2.

## Standalone RTL checks

```sh
export BUNDLE_GEMFILE="$CIRCT_WORKSPACE_ROOT/Gemfile"
rtl="$PWD/tools/ao486/system/rtl"
stage="$(mktemp -d)"
python3 "$rtl/prepare.py" --workspace "$CIRCT_WORKSPACE_ROOT" --output "$stage"
(
  cd "$stage" || exit 1
  verilator --lint-only --top-module system -f files.f -Wno-fatal
  verilator --binary --timing --top-module rtl_test -f files.f "$rtl/rtl_test.sv" \
    --x-initial 0 --x-assign 0 -Wno-fatal -Wno-PINMISSING
  ./obj_dir/Vrtl_test
)
```

Pass `--reference /path/to/ao486_MiSTer` to override the workspace path or
use a source archive. The script verifies Git HEAD for checkouts and checks
the expected number of replacements for each source edit. The web build
also verifies the original HDL and Quartus input digests before staging
and when packaging the source archive. Use an external
staging directory. All paths in `files.f` are relative to that directory.

The upstream RTL emits warnings about signal widths, unconnected optional
ports, and combinational logic, so the lint command keeps warnings nonfatal.
The testbench checks cache byte enables and both L2 half-words, VGA host
and scan read timing, IDE buffers, and MLAB reads. It also counts pixel,
RTC, sound and joystick clock enables over 250,000 clocks and loops bytes
through the synthesized serial and MPU-401 UARTs.

## Hardware boundary

The top is upstream `rtl/system.v`. Preparation follows `files.qip` in
Quartus order for L2, the I/O bus, DMA, interrupt and
timer controllers, RTC, floppy, IDE, PS/2, VGA, joystick, UARTs and audio
devices. Platform-specific parts in the outer MiSTer `emu` wrapper stay
outside the simulation. These include the board PLL, HPS extension and
CD audio mixer. The host drives external clocks, memory and media interfaces
as described in [the parent directory](../).

The staged sources use the following portability changes.

- [raised_cpu.rb](../../raised_cpu.rb) compiles the workspace's
  `examples/ao486/raised` Ruby through FIRRTL and CIRCT. Its `ao486.sv`
  replaces the Quartus CPU, L1 and private helpers. The board connects
  public CPU outputs for writeback, EIP and CS. The board RAM models
  have distinct names to avoid collisions with the CPU models.
- Only the native `--reference-cpu` baseline uses the Quartus CPU.
  Preparation omits its `cpu_export` ModelSim trace sink guarded by
  `synthesis translate_off` and reads the matching pipeline wires.
- Static initializers in clocked blocks move to module scope. This keeps the
  VGA, RTC, joystick and sound frequency accumulators from restarting on
  every edge. It also preserves power-on state for the VGA frame counter
  and system control port. The SAA1099 constant arrays become local parameters.
- GHDL synthesizes the upstream VHDL 16550 twice, once per `MPU_MODE` value.
  The staged VHDL makes the FIFO Gray-code operand widths and counter ranges
  explicit. It removes the redundant zero initializer on the UART word
  length so the MPU’s fixed 8N1 setting survives constant folding.
  The Verilog wrapper selects the two specialized hierarchies and
  supplies the default `DIV2` input on the serial ports.
- [memories.sv](memories.sv) implements the Cyclone V configurations used
  by this revision. L1 (reference only) and L2 register their read addresses. L2 writes
  64 bits with byte enables and reads the low or high 32 bits selected by
  the read address. Cache tags and the snoop FIFO use asynchronous MLAB
  reads. VGA and IDE replace the `altera_mf` bindings in `bram.vhd` with
  registered addresses and unregistered data. VGA host writes are visible
  after the rising host edge, and the scan clock enable holds its read
  address. RAM starts at zero with the Verilator flags above. Simultaneous
  same-location accesses across ports use deterministic simulation ordering
  where the FPGA leaves the result unspecified.

See [the upstream license](../../../../assets/ao486/LICENSE) and
[the component and runtime notices](../../../../assets/ao486/system_licenses/NOTICE.txt).
Keep the notices and license texts with distributions of the model.
