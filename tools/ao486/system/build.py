#!/usr/bin/env python3
"""Build native and browser runners from one elaboration of MiSTer system.v."""
import argparse
import concurrent.futures
import hashlib
import os
import re
from pathlib import Path
import shutil
import subprocess
import sys
import time

sys.dont_write_bytecode = True
from metadata import HERE, WEB, assets
from source import source_archive

VFLAGS = ["--top-module", "system", "--prefix", "Vsystem", "-f", "files.f", "-Wno-fatal",
          "--x-initial", "0", "--x-assign", "0", "--noassert", "-O3"]
EXPORTS = """sim_wasm_alloc sim_wasm_dealloc sim_create sim_destroy sim_free_error sim_get_caps
             sim_signal sim_exec sim_trace sim_blob runner_get_caps runner_probe runner_run
             ao486_mount ao486_key ao486_screen ao486_read_memory""".split()
CXX = os.environ.get("CXX", "c++")
VL = os.environ.get("VERILATOR", "verilator")


def run(build, *cmd, log=None):
    if log is None:
        subprocess.run(cmd, cwd=build, check=True)
        return
    with (build / log).open("w") as out:
        result = subprocess.run(cmd, cwd=build, stdout=out, stderr=subprocess.STDOUT)
    if result.returncode:
        lines = (build / log).read_text().splitlines()
        print("\n".join([line for line in lines[:-25] if "error" in line.lower()][:10] + lines[-25:]),
              file=sys.stderr)
        raise RuntimeError(f"{cmd[0]} failed. See {build / log}")


def digest(files, args):
    h = hashlib.sha256(repr(args).encode())
    for path in files:
        h.update(str(path).encode())
        h.update(hashlib.sha256(path.read_bytes()).digest())
    return h.hexdigest()


def compile_model(build, jobs, wasm):
    target = "wasm" if wasm else "native"
    dest = build / target
    dest.mkdir(exist_ok=True)
    include = Path(subprocess.check_output([VL, "--getenv", "VERILATOR_ROOT"], text=True).strip()) / "include"
    compiler = "em++" if wasm else CXX
    flags = ["-Iobj", f"-I{include}", f"-I{include / 'vltstd'}", "-include", "cstdint",
             "-std=c++17", "-O3", "-DNDEBUG"]
    runtime = [include / "verilated.cpp", include / "verilated_threads.cpp"]
    if wasm:
        flags.extend(["-DVL_IGNORE_UNKNOWN_ARCH", "-fno-stack-protector", "-frtti"])
        host = [HERE / "compat.cpp", HERE / "wasm.cpp"]
    else:
        flags.extend(["-march=native", "-pthread"])
        runtime.append(include / "verilated_dpi.cpp")
        host = [HERE / "main.cpp"]
    obj = build / "obj"
    # Only link translation units listed in this elaboration. Old split
    # files can remain after changing Verilator versions or compile flags.
    classes = (obj / "Vsystem_classes.mk").read_text()
    generated = sorted(obj / (name + ".cpp") for name in re.findall(
        r"(?m)^\s+(Vsystem\w*)\s+", classes))
    if not generated:
        raise RuntimeError("Verilator emitted no system model")
    # Verilator rewrites header mtimes on re-elaboration. Reuse compiled
    # objects only if tool versions, flags, headers and source content match.
    versions = [subprocess.check_output([exe, "--version"], text=True) for exe in (compiler, VL)]
    common = digest(sorted(obj.glob("*.h")), [compiler, flags, versions])
    host_headers = sorted(HERE.glob("*.hpp")) + [HERE / "pins.def"]

    def compile_source(source):
        path = dest / (source.name + ".o")
        stamp = path.with_suffix(".sha256")
        key = digest([source] + (host_headers if source in host else []), common)
        if path.exists() and stamp.exists() and stamp.read_text() == key:
            return path
        stamp.write_text("")
        run(build, compiler, *flags, "-c", source, "-o", path, log=path.with_suffix(".log"))
        stamp.write_text(key)
        return path

    print(f"Building {target} with {compiler} ({jobs} jobs)", flush=True)
    with concurrent.futures.ThreadPoolExecutor(jobs) as pool:
        objects = list(pool.map(compile_source, runtime + generated + host))
    if wasm:
        output = build / "ao486_system.wasm"
        run(build, compiler, "-O2", "--no-entry", "-Wl,--export-memory", "-sASSERTIONS=0",
            # Keep the hot functions small enough for browser JIT tiers.
            "-sBINARYEN_EXTRA_PASSES=--one-caller-inline-max-function-size=400",
            "-sWASM_BIGINT", "-sSTACK_SIZE=1048576", "-sINITIAL_MEMORY=67108864",
            *(f"-Wl,--export={name}" for name in EXPORTS), "-o", output, *objects)
    else:
        output = dest / "ao486-system"
        run(build, compiler, "-pthread", *objects, "-latomic", "-o", output)
    print(output, flush=True)
    return output


def tests(build, jobs):
    test = HERE / "test"
    print("Checking host pins, memory primitives, clock dividers, UARTs and controller handshakes", flush=True)
    run(build, CXX, "-std=c++17", "-O2", test / "devices.cpp", "-o", "devices")
    run(build, "./devices")
    run(build, VL, "--cc", "--exe", "--build", "-j", str(jobs), "--top-module", "device_pins",
        "--Mdir", "test_pins", "-Wno-WIDTH", "-Wno-PINMISSING", test / "device_pins.sv",
        test / "device_pins.cpp", "rtl/soc/floppy.v", "rtl/soc/ps2.v", "rtl/soc/rtc.v",
        "rtl/common/simple_fifo.v", "rtl/common/simple_ram.v", log="pins.log")
    run(build, "test_pins/Vdevice_pins")
    run(build, VL, "--binary", "--timing", "-j", str(jobs), "--top-module", "rtl_test",
        "--Mdir", "test_rtl", "-f", "files.f", HERE / "rtl/rtl_test.sv", "--x-initial", "0",
        "--x-assign", "0", "-Wno-fatal", "-Wno-PINMISSING", log="rtl.log")
    run(build, "test_rtl/Vrtl_test")


def build_all(args, reference, build):
    start = time.monotonic()
    if build.is_relative_to(reference):
        raise ValueError("The build directory must be outside the reference checkout")
    build.mkdir(exist_ok=True, parents=True)
    run(build, sys.executable, HERE / "rtl/prepare.py", "--reference", reference,
        "--output", build, log="prepare.log")
    if args.test:
        tests(build, args.jobs)
    shutil.copyfile(HERE / "probes.vlt", build / "probes.vlt")
    print("Elaborating system.v", flush=True)
    run(build, VL, "--cc", "--Mdir", "obj", "probes.vlt", *VFLAGS, log="verilator.log")
    if args.native or not args.wasm:
        native = compile_model(build, args.jobs, False)
    if args.wasm or not args.native:
        run(build, VL, "--xml-only", "--xml-output", "board.xml", "--Mdir", "view", *VFLAGS,
            log="xml.log")
        compile_model(build, args.jobs, True)
        for path, data in assets(build, source_archive(reference)).items():
            if args.check:
                if not path.exists() or path.read_bytes() != data:
                    raise RuntimeError(f"Generated artifact differs from {path}")
            else:
                path.parent.mkdir(exist_ok=True, parents=True)
                path.write_bytes(data)
            print(hashlib.sha256(data).hexdigest(), path.relative_to(WEB))
    print(f"Completed in {time.monotonic() - start:.2f} s", flush=True)
    if args.run is not None:
        os.execv(native, [str(native), "--software", str(args.workspace / "examples/ao486/software"),
                          *args.run])


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--workspace", type=Path, default=os.getenv("CIRCT_WORKSPACE_ROOT"),
                        help="circt-workspace root, defaults to CIRCT_WORKSPACE_ROOT")
    parser.add_argument("--reference", type=Path, help="override examples/ao486/reference")
    parser.add_argument("--build-dir", type=Path, default=WEB / "build/verilator/ao486-system")
    parser.add_argument("-j", "--jobs", type=int, default=min(os.cpu_count() or 1, 4))
    parser.add_argument("--native", action="store_true", help="native only (default builds both)")
    parser.add_argument("--wasm", action="store_true", help="web only (default builds both)")
    parser.add_argument("--check", action="store_true", help="compare web artifacts without updating")
    parser.add_argument("--test", action="store_true", help="also run hardware tests without firmware")
    parser.add_argument("--run", nargs=argparse.REMAINDER, help="start the native executable with these options")
    args = parser.parse_args()
    if args.jobs <= 0:
        parser.error("--jobs must be positive")
    if args.run is not None:
        # Preserve the executable's stdout for JSON lines and the terminal.
        sys.stdout = sys.stderr
        if not args.workspace:
            parser.error("--run needs --workspace for DOS media")
        if args.test or args.wasm or args.check:
            parser.error("--run is for the native executable. Run --test or --wasm separately.")
        args.native = True
    if args.check:
        args.wasm = True
    if not args.workspace and not args.reference:
        parser.error("set CIRCT_WORKSPACE_ROOT, --workspace or --reference")
    reference = args.reference or args.workspace / "examples/ao486/reference"
    if not (reference / "rtl/system.v").is_file():
        parser.error(f"Missing {reference}/rtl/system.v. Run git submodule update --init examples/ao486/reference in circt-workspace.")
    try:
        build_all(args, reference.resolve(), args.build_dir.resolve())
    except (ValueError, OSError, RuntimeError, subprocess.CalledProcessError) as error:
        parser.exit(1, f"build.py: {error}\n")


if __name__ == "__main__":
    main()
