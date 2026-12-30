#!/usr/bin/env python3
"""Stage MiSTer's rtl/system.v for native and WebAssembly Verilator builds."""
import argparse
import os
from pathlib import Path
import re
import shutil
import subprocess

HERE = Path(__file__).resolve().parent
REVISION = "7429fac61c51356d88a1caed49d079f7ce439479"
# The MiSTer wrapper, its board-specific IP and the CD audio mixer live
# outside system.v. memories.sv implements the bram.vhd configurations.
SKIP = {
    "ao486.sv", "rtl/pll2.qip", "rtl/hps_ext.v", "rtl/soc/cdda.v",
    "rtl/common/bram.vhd",
}


# The raised CPU includes both Quartus' CPU list and its L1, FIFO and
# multiplier. The system shell still owns L2 and the device memories.
CPU_HELPERS = {"rtl/cache/l1_icache.v", "rtl/common/simple_mult.v", "rtl/common/simple_fifo_mlab.v"}


def cpu_source(path):
    return path.parts[:2] == ("rtl", "ao486") or str(path) in CPU_HELPERS


def emit_cpu(workspace, output, ruby_dir):
    # The archived sources include the same Ruby tree and loader. Its SDK
    # bundle can be supplied separately through BUNDLE_GEMFILE.
    command = ["bundle", "exec", "ruby", HERE.parents[1] / "raised_cpu.rb", workspace, output]
    if ruby_dir:
        command.append(ruby_dir)
    env = dict(os.environ)
    if (workspace / "Gemfile").exists():
        env["BUNDLE_GEMFILE"] = str(workspace / "Gemfile")
    subprocess.run(command, cwd=workspace, check=True, env=env)


def monitor(text, reference_cpu):
    # Preserve the same read-only taps for the independent native baseline.
    # Production uses public ports, never Verilator's private CPU hierarchy.
    signals = [("wr_eip", "[31:0] ", "wr_eip"), ("cs_cache", "[63:0] ", "cs_cache"),
               ("wr_finished", "", "pipeline_inst.write_inst.wr_finished")]
    wires, pins = [], []
    for name, width, internal in signals:
        init = f" = ao486.{internal}" if reference_cpu else ""
        wires.append(f"wire {width}cpu_trace_{name}{init};")
        if not reference_cpu:
            pins.append(f"    .trace_{name}(cpu_trace_{name}),")
    instance = "ao486 ao486\n("
    if text.count(instance) != 1:
        raise ValueError("Expected one ao486 CPU in system.v")
    return text.replace(instance, "\n".join([*wires, instance, *pins]))


def sources(reference, project=Path("files.qip")):
    """Use Quartus' source order without evaluating arbitrary Tcl."""
    for line in (reference / project).read_text().splitlines():
        line = line.strip()
        if not line or line.startswith("#"):
            continue
        match = re.fullmatch(
            r"set_global_assignment -name (\w+) "
            r"(?:\[file join \$::quartus\(qip_path\) )?([\w./]+)(?: \])?", line)
        if not match:
            raise ValueError(f"Unrecognized assignment in {project}: {line}")
        kind, name = match.groups()
        path = project.parent / name
        if path.is_absolute() or ".." in path.parts:
            raise ValueError(f"Expected a relative source path in {project}: {name}")
        if str(path) in SKIP or kind in {"SEARCH_PATH", "SDC_FILE"}:
            continue
        if kind == "QIP_FILE":
            yield from sources(reference, path)
        elif kind in {"VHDL_FILE", "VERILOG_FILE", "SYSTEMVERILOG_FILE"}:
            yield path
        else:
            raise ValueError(f"Unknown source kind in {project}: {kind}")


def adapt(path, text):
    """Apply only the expected portability edits to the pinned sources."""
    def replace(pattern, replacement, expected=1):
        nonlocal text
        text, count = re.subn(pattern, replacement, text)
        if count != expected:
            raise ValueError(f"{path}: expected {expected} matches for {pattern!r}, got {count}")

    # These clock dividers carry a fractional remainder between cycles.
    # A local declaration initializer can be executed at every edge in
    # Verilator, keeping ce_video, RTC ticks and sound permanently low.
    # Lift the declaration, keeping distinct names for each local 'sum'.
    accumulators = {
        "vga.v": ("video",), "rtc.v": ("800hz", "8192hz"),
        "sound.v": ("1us", "saa"), "sound_dsp.v": ("smp",),
        "joystick.v": ("grav", "timed"),
    }
    if path.name in accumulators:
        names = iter(accumulators[path.name])

        def lift(match):
            clock, decl, name, body = match.groups()
            replacement = "sum_" + next(names)
            return re.sub(rf"\b{name}\b", replacement, f"{decl}\n{clock}{body}")

        replace(r"(?ms)^(always @\(posedge clk(?:_vga)?\) begin)\n\s+"
                r"(reg \[27:0\] (sum(?:_grav|_timed)?) = (?:28'd)?0;)(.*?^end\b)",
                lift, len(accumulators[path.name]))

    if path.name == "gh_fifo_async_sr.vhd":
        # GHDL requires static aggregate choices and equal operand widths
        # for the Gray-code XOR. Quartus implicitly extends the RHS.
        replace(r"\(queue_depth => '1', \(queue_depth-1\) => '1', others => '0'\)",
                "\"11\" & (queue_depth - 2 downto 0 => '0')", 3)
        replace(r"xor (n_add_(?:RD|WR)\(queue_depth downto 1\))", r"xor ('0' & \1)", 3)
    elif path.name in {"gh_uart_16550.vhd", "gh_uart_Rx_8bit.vhd", "gh_uart_Tx_8bit.vhd"}:
        # Align actual and formal integer ranges for the UART counters.
        top = path.name == "gh_uart_16550.vhd"
        replace(r"(num_bits +: (?:in )?integer)", r"\1 range 0 to 8", 3 if top else 1)
        if top:
            # LCR fully drives num_bits, including constant 8N1 in MPU mode.
            # GHDL otherwise emits an initial zero alongside an always @*
            # that has no sensitivity once the MPU's LCR is constant.
            replace(r"(signal num_bits +: integer range 0 to 8):=0;", r"\1;")
        else:
            replace(r"(signal [TR]_WCOUNT : integer range 0 to )15", r"\g<1>8")
        if path.name == "gh_uart_Tx_8bit.vhd":
            replace("D_LD_v : integer range 1 to 15", "D_LD_v : integer range 0 to 15")
    elif path.name == "uart.v":
        # GHDL specializes MPU_MODE at synthesis time. Make the VHDL
        # default for DIV2 explicit on the regular serial port.
        replace(re.escape("gh_uart_16550 #(1'b1)"), "mpu_gh_uart_16550")
        replace(re.escape(".CS(cs & (read | write)),"), r"\g<0>\n    .DIV2(1'b0),")
    elif path.name == "pipeline.v":
        # Honor the translate_off guard on the ModelSim-only trace sink.
        replace(r"(?s)// synthesis translate_off\ncpu_export cpu_export_inst\(.*?\);\n"
                r"// synthesis translate_on", "")
    elif path.name in {"system.v", "vga.v"}:
        # Preserve static local initialization in clocked blocks without
        # mixing blocking and nonblocking assignments in Verilator.
        if path.name == "system.v":
            clock, regs = "clk_sys", "reg in_reset = 1;"
        else:
            clock = "clk_vga"
            regs = "reg [31:0] pixcnt = 32'd0, pix60;\n\treg old_sync = 1'd0;"
        always = f"always @(posedge {clock}) begin"
        replace(re.escape(always + "\n\t" + regs), regs + "\n" + always)
    elif path.name == "saa1099.sv":
        # These constant unpacked lookup tables are ROMs.
        replace(r"(?m)^wire(?= +(?:\[[13]:0\] )?(?:phases|env|levels)\[)",
                "localparam logic", 3)
    return text


def synthesize_uart(output, uart, mode):
    cmd = [os.environ.get("GHDL", "ghdl"), "--synth", "--std=08", "-fsynopsys",
           "--out=verilog", f"-gMPU_MODE='{mode}'", *uart, "-e", "gh_uart_16550"]
    result = subprocess.check_output(cmd, cwd=output, text=True)
    if not re.search(r"(?m)^module gh_uart_16550\b", result):
        raise ValueError("GHDL did not emit the gh_uart_16550 module")
    if mode:
        # Separate module namespaces for the two elaborated hierarchies.
        result = re.sub(r"(?m)^([ \t]*(?:module )?)gh_", r"\1mpu_gh_", result)
    filename = f"uart{mode}.v"
    (output / filename).write_text(result)
    return filename


def check_revision(reference):
    if (reference / ".git").exists():
        revision = subprocess.check_output(
            ["git", "-C", reference, "rev-parse", "HEAD"], text=True).strip()
        if revision != REVISION:
            raise ValueError(f"Expected ao486_MiSTer at {REVISION}, found {revision}")


def prepare(reference, output, *, workspace, reference_cpu=False, ruby_dir=None):
    check_revision(reference)
    if output.is_relative_to(reference):
        raise ValueError("Use a build directory outside the ao486_MiSTer checkout")
    if not shutil.which(os.environ.get("GHDL", "ghdl")):
        raise ValueError("Install GHDL with synthesis support or set GHDL to its executable")

    output.mkdir(exist_ok=True, parents=True)
    shutil.copyfile(HERE / "memories.sv", output / "memories.sv")
    files = ["memories.sv"]
    if reference_cpu:
        files.append("+incdir+rtl/ao486")
        cpu = Path("rtl/ao486")
        (output / cpu).mkdir(exist_ok=True, parents=True)
        shutil.copyfile(reference / cpu / "startup_default.v", output / cpu / "startup_default.v")
        shutil.copytree(reference / cpu / "autogen", output / cpu / "autogen", dirs_exist_ok=True)
    else:
        emit_cpu(workspace, output, ruby_dir)
        files.append("ao486.sv")

    uart = []
    for path in sources(reference):
        if not reference_cpu and cpu_source(path):
            continue
        staged = output / path
        staged.parent.mkdir(exist_ok=True, parents=True)
        text = adapt(path, (reference / path).read_text())
        if path == Path("rtl/system.v"):
            text = monitor(text, reference_cpu)
        # Keep the CPU's emitted memory modules byte-identical to the
        # CPU-only build. Rename only instances in the board sources.
        text = re.sub(r"(?m)^([ \t]*)(altsyncram|altdpram)\b", r"\1board_\2", text)
        staged.write_text(text)
        (uart if path.suffix == ".vhd" else files).append(str(path))

    files.extend(synthesize_uart(output, uart, mode) for mode in (0, 1))
    (output / "files.f").write_text("\n".join(files) + "\n")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--workspace", type=Path, help="circt-workspace checkout")
    parser.add_argument("--reference", type=Path, help="ao486_MiSTer checkout or source archive")
    parser.add_argument("--output", type=Path, required=True, help="staging directory")
    parser.add_argument("--reference-cpu", action="store_true", help="Stage the native baseline only")
    parser.add_argument("--ruby-dir", type=Path, help="Editable alternative CPU tree for native tests")
    args = parser.parse_args()
    if not args.reference and not args.workspace:
        parser.error("supply --reference or --workspace")
    source = args.reference or args.workspace / "examples/ao486/reference"
    try:
        workspace = args.workspace or source.resolve().parents[2]
        prepare(source.resolve(), args.output.resolve(), workspace=workspace.resolve(),
                reference_cpu=args.reference_cpu, ruby_dir=args.ruby_dir)
    except (ValueError, OSError, subprocess.CalledProcessError) as error:
        parser.exit(1, f"prepare.py: {error}\n")
