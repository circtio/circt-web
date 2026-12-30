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
import tempfile
import time

sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).resolve().parents[2]))
from verilator_hierarchy import check_verilator
from metadata import HERE, WEB, assets, provenance
from source import REFERENCE_SHA256, reference_inputs, source_archive

VFLAGS = ["--top-module", "system", "--prefix", "Vsystem", "-f", "files.f", "-Wno-fatal",
          "--x-initial", "0", "--x-assign", "0", "--noassert", "-O3"]
EXPORTS = """sim_wasm_alloc sim_wasm_dealloc sim_create sim_destroy sim_free_error sim_get_caps
             sim_signal sim_exec sim_trace sim_blob runner_get_caps runner_probe runner_run
             ao486_mount ao486_load_program ao486_key ao486_screen ao486_read_memory""".split()
CXX = os.environ.get("CXX", "c++")
VL = os.environ.get("VERILATOR", "verilator")


def run(build, *cmd, log=None, env=None):
    if log is None:
        subprocess.run(cmd, cwd=build, check=True, env=env)
        return
    with (build / log).open("w") as out:
        result = subprocess.run(cmd, cwd=build, stdout=out, stderr=subprocess.STDOUT, env=env)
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


def compile_model(build, jobs, wasm, *, target=None, compiler=None, extra=(), profile=None):
    target = target or ("wasm" if wasm else "native")
    dest = build / target
    dest.mkdir(parents=True, exist_ok=True)
    include = Path(subprocess.check_output([VL, "--getenv", "VERILATOR_ROOT"], text=True).strip()) / "include"
    compiler = compiler or ("em++" if wasm else CXX)
    flags = ["-Iobj", f"-I{include}", f"-I{include / 'vltstd'}", "-include", "cstdint",
             "-std=c++17", "-O3", "-DNDEBUG"]
    runtime = [include / "verilated.cpp", include / "verilated_threads.cpp"]
    if wasm:
        # Paths such as __FILE__ in runtime diagnostics must not encode the
        # build host's installation prefix or staging directory in the module.
        flags.extend(["-DVL_IGNORE_UNKNOWN_ARCH", "-fno-stack-protector", "-frtti",
                      f"-ffile-prefix-map={include.parent}=verilator",
                      f"-ffile-prefix-map={build}=build", f"-ffile-prefix-map={HERE}=system"])
        host = [HERE / "compat.cpp", HERE / "wasm.cpp"]
    else:
        flags.extend(["-march=native", "-pthread", *extra])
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
    dependencies = sorted(obj.glob("*.h"))
    if profile:
        dependencies.append(profile)
    common = digest(dependencies, [compiler, flags, versions])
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
        run(build, compiler, "-pthread", *extra, *objects, "-latomic", "-o", output)
    print(output, flush=True)
    return output


def pgo_tools():
    # Resolve relative tool paths before changing into the build directory.
    # Preserve the clang++ symlink name: it selects C++ mode in the driver.
    compiler = shutil.which(os.environ.get("CXX", "clang++"))
    version = subprocess.check_output([compiler, "--version"], text=True) if compiler else ""
    match = re.search(r"clang version (\d+)", version, re.IGNORECASE)
    if not match:
        raise ValueError("--pgo requires Clang. Set CXX to clang++.")
    major = match[1]
    if "LLVM_PROFDATA" in os.environ:
        tool = shutil.which(os.environ["LLVM_PROFDATA"])
    else:
        tool = shutil.which(f"llvm-profdata-{major}") or shutil.which("llvm-profdata")
    if not tool:
        raise ValueError(f"--pgo requires llvm-profdata for Clang {major}. Set LLVM_PROFDATA to its path.")
    version = subprocess.check_output([tool, "merge", "--version"], text=True)
    llvm = re.search(r"LLVM version (\d+)", version, re.IGNORECASE)
    if llvm and llvm[1] != major:
        raise ValueError(f"--pgo found Clang {major} but llvm-profdata {llvm[1]}. "
                         f"Set LLVM_PROFDATA to llvm-profdata-{major}.")
    return os.path.abspath(compiler), os.path.abspath(tool), version


def compile_pgo(build, jobs, software):
    compiler, tool, tool_version = pgo_tools()
    media = [software / name for name in ("rom/boot0.rom", "rom/boot1.rom", "bin/msdos622_boot.img")]
    cycles = 450000
    args = ["--software", str(software), "--cycles", str(cycles)]
    key = digest(media, [args, tool, tool_version])

    # Keep both passes independent of the normal native and WebAssembly objects.
    try:
        trainer = compile_model(build, jobs, False, target="native-pgo/train",
                                compiler=compiler, extra=("-fprofile-generate",))
    except subprocess.CalledProcessError as error:
        raise RuntimeError("--pgo link failed. Check that Clang's compiler-rt profile runtime is installed.") from error
    profile = trainer.parent / "boot.profdata"
    stamp = profile.with_suffix(".sha256")
    # Include the object stamps as well as the linked model so changes to
    # flags, sources or tool versions invalidate even identical machine code.
    key = digest([trainer, *sorted(trainer.parent.glob("*.cpp.sha256"))], key)
    if not (profile.is_file() and stamp.is_file() and stamp.read_text() == digest([profile], key)):
        print(f"Training native profile on {cycles} system clocks", flush=True)
        with tempfile.TemporaryDirectory(dir=trainer.parent) as tmp:
            raw = Path(tmp) / "boot.profraw"
            merged = Path(tmp) / "boot.profdata"
            # LLVM expands percent escapes in the pattern, so keep the
            # user-supplied build path out of LLVM_PROFILE_FILE.
            run(raw.parent, trainer, *args, log=trainer.parent / "boot.log",
                env={**os.environ, "LLVM_PROFILE_FILE": raw.name})
            run(build, tool, "merge", "-o", merged, raw)
            merged.replace(profile)
        stamp.write_text(digest([profile], key))
    return compile_model(build, jobs, False, target="native-pgo", compiler=compiler,
                         extra=(f"-fprofile-use={profile}",), profile=profile)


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
    check_verilator(VL)
    start = time.monotonic()
    if build.is_relative_to(reference):
        raise ValueError("The build directory must be outside the reference checkout")
    # The original Quartus CPU is a separate native-only reference. Never
    # share its Verilator outputs or profile cache with the Ruby CPU.
    options = []
    if args.reference_cpu:
        build = build / "reference-cpu"
        options.append("--reference-cpu")
    elif args.native and not args.wasm and os.environ.get("AO486_RUBY_DIR"):
        options.extend(["--ruby-dir", Path(os.environ["AO486_RUBY_DIR"]).resolve()])
    workspace = (args.workspace or reference.parents[2]).resolve()
    web = args.wasm or not args.native
    build.mkdir(exist_ok=True, parents=True)
    # Stage from the checked bytes. A temporary edit in the checkout during
    # CPU lowering must not affect either side of the native comparison.
    with tempfile.TemporaryDirectory(dir=build) as tmp:
        for name, data in reference_inputs(reference).items():
            path = Path(tmp) / name
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_bytes(data)
        run(build, sys.executable, HERE / "rtl/prepare.py", "--workspace", workspace, "--reference", tmp,
            "--output", build, *options, log="prepare.log")
    if args.test:
        tests(build, args.jobs)
    shutil.copyfile(HERE / "probes.vlt", build / "probes.vlt")
    record = provenance(build, workspace) if web else None
    print("Elaborating system.v", flush=True)
    run(build, VL, "--cc", "--Mdir", "obj", "probes.vlt", *VFLAGS, log="verilator.log")
    if args.native or not args.wasm:
        native = compile_pgo(build, args.jobs, args.software) if args.pgo else compile_model(build, args.jobs, False)
    if web:
        run(build, VL, "--json-only", "--json-only-output", "board.json", "--Mdir", "view", *VFLAGS,
            log="json.log")
        compile_model(build, args.jobs, True)
        archive = source_archive(reference, workspace, build)
        if provenance(build, workspace) != record:
            raise RuntimeError("Full-system sources changed during compilation")
        record["reference_sha256"] = REFERENCE_SHA256
        for path, data in assets(build, archive, record).items():
            if args.check:
                if not path.exists() or path.read_bytes() != data:
                    raise RuntimeError(f"Generated artifact differs from {path}")
            else:
                path.parent.mkdir(exist_ok=True, parents=True)
                path.write_bytes(data)
            print(hashlib.sha256(data).hexdigest(), path.relative_to(WEB))
    print(f"Completed in {time.monotonic() - start:.2f} s", flush=True)
    if args.run is not None:
        os.execv(native, [str(native), *args.run])


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--workspace", type=Path, default=os.getenv("CIRCT_WORKSPACE_ROOT"),
                        help="circt-workspace root, defaults to CIRCT_WORKSPACE_ROOT")
    parser.add_argument("--reference", type=Path, help="override examples/ao486/reference")
    parser.add_argument("--build-dir", type=Path, default=WEB / "build/verilator/ao486-system")
    parser.add_argument("-j", "--jobs", type=int, default=min(os.cpu_count() or 1, 4))
    parser.add_argument("--native", action="store_true", help="native only (default builds both)")
    parser.add_argument("--reference-cpu", action="store_true",
                        help="original upstream CPU for a separate native differential run only")
    parser.add_argument("--pgo", action="store_true",
                        help="native only, train Clang profile with local DOS media (requires llvm-profdata)")
    parser.add_argument("--software", type=Path,
                        help="DOS software directory for --pgo or --run (default: examples/ao486/software)")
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
        if args.test or args.wasm or args.check:
            parser.error("--run is for the native executable. Run --test or --wasm separately.")
        args.native = True
    if args.pgo:
        if args.wasm or args.check:
            parser.error("--pgo is native only. Run --wasm or --check separately.")
        args.native = True
    if args.pgo or args.run is not None:
        if args.run and "--software" in args.run:
            # Honor the native command's last override for training as well.
            index = len(args.run) - args.run[::-1].index("--software")
            if index == len(args.run):
                parser.error("--software needs a directory")
            args.software = Path(args.run[index])
        else:
            if args.software is None and args.workspace:
                args.software = args.workspace / "examples/ao486/software"
            if not args.software:
                parser.error("--pgo and --run need --workspace or --software for DOS media")
            if args.run is not None:
                args.run[:0] = ["--software", str(args.software)]
        args.software = args.software.resolve()
    if args.check:
        args.wasm = True
    if args.reference_cpu and (not args.native or args.wasm):
        parser.error("--reference-cpu is for native comparisons only. Specify --native without --wasm or --check.")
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
