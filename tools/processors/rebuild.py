#!/usr/bin/env python3
"""Rebuild one browser processor from its standalone source distribution."""
import argparse
import concurrent.futures
import json
import os
from pathlib import Path
import re
import shlex
import shutil
import subprocess
import tempfile

# Input filenames are relative to the root of the corresponding source archive.
MODELS = {
    "boom": ("BoomBoard", "BoomTile.sv", "VBoomBoard"),
    "a2o": ("a2owb", "a2owb.sv", "Va2owb"),
    "sparc_t2": ("t2", "t2.sv", "Vt2"),
    "sparc_t1": ("OpenSPARCT1", "OpenSPARCT1.sv", "VT1"),
    "nvdla": ("NV_nvdla", "NV_nvdla.sv", "VNV_nvdla"),
}
GUESTS = {
    "boom": ("riscv64-unknown-elf", "generic-rv64", ["boom"]),
    "a2o": ("powerpc64-unknown-linux-gnu", "generic", ["a2o-serial", "a2o-split"]),
    "sparc_t2": ("sparcv9-unknown-linux-gnu", "v9", ["t2"]),
}
EXPORTS = """sim_wasm_alloc sim_wasm_dealloc sim_create sim_destroy sim_free_error
sim_get_caps sim_signal sim_exec sim_trace sim_blob runner_get_caps runner_probe
runner_mem runner_control runner_run processor_reset processor_run""".split()


def call(*args):
    subprocess.run(args, check=True)


def port_directory(board, pins):
    ports = []
    for line in pins.splitlines():
        match = re.fullmatch(r"PIN\(([a-z][a-z0-9_]*), (\d+)\)", line)
        if not match or not 1 <= int(match[2]) <= 32:
            raise ValueError("Invalid probe " + line)
        ports.append(dict(name=match[1], direction="out", width=int(match[2])))
    if len({pin["name"] for pin in ports}) != len(ports):
        raise ValueError("Duplicate processor pin")
    return json.dumps(dict(name=MODELS[board][0], ports=ports), separators=(",", ":"))


def assemble(board, folder, scratch):
    triple, cpu, programs = GUESTS[board]
    mc = os.getenv("LLVM_MC") or shutil.which("llvm-mc-19") or "llvm-mc"
    copy = os.getenv("LLVM_OBJCOPY") or shutil.which("llvm-objcopy-19") or "llvm-objcopy"
    for name in programs:
        obj = scratch / (name + ".o")
        call(mc, "-triple=" + triple, "-mcpu=" + cpu, "-filetype=obj", folder / (name + ".s"), "-o", obj)
        call(copy, "-O", "binary", "--only-section=.text", obj, folder / (name + ".bin"))


def guest_header(board, folder):
    if board == "nvdla":
        # The CSB register program and memory live in guest/layer.hpp
        # and guest/accelerator.hpp, shared with the native host.
        return ""
    if board == "sparc_t1":
        text = ""
        for name in ("program", "load"):
            lines = (folder / (name + ".txt")).read_text("ascii").splitlines(keepends=True)
            text += "constexpr char " + name + "_text[] =\n"
            text += "\n".join(map(json.dumps, lines)) + ";\n"
        return text
    width = 8 if board == "sparc_t2" else 4
    order = "little" if board == "boom" else "big"
    text = ""
    for name in GUESTS[board][2]:
        raw = (folder / (name + ".bin")).read_bytes()
        if not raw or len(raw) % width or len(raw) > 4096:
            raise ValueError("Invalid ROM length")
        words = [hex(int.from_bytes(raw[i:i+width], order)) for i in range(0, len(raw), width)]
        text += f"constexpr uint{width * 8}_t {name.replace('-', '_')}[] = {{"
        text += ", ".join(words) + "};\n"
    return text


def verilate(board, obj):
    top, rtl, prefix = MODELS[board]
    flags = ["--cc", "--Mdir", obj, "--top-module", top, "--prefix", prefix, "--threads", "1", "-Wno-fatal"]
    if board == "sparc_t1":
        flags += ["--x-assign", "0", "--x-initial", "0", "--timescale", "1ps/1ps",
                  "-Wno-UNOPTFLAT", "--output-split", "10000", "--output-split-cfuncs", "2000",
                  "simulation/l2/raised.vlt"]
    else:
        flags += ["--no-timing", "--output-split", "12000", "--output-split-cfuncs", "400", "-DSYNTHESIS"]
        if board in ("a2o", "nvdla"):
            flags += ["--x-initial", "0"]
        if board == "boom":
            flags += ["-DCIRCT_RAISED_TILE"]
    call("verilator", *flags, "rtl/" + rtl, *(["rtl/board.sv"] if board == "boom" else []))


def compile_flags(obj, inc):
    return ["em++", "-O2", "-std=c++17", "-include", "cstdint", "-frtti",
            "-DVL_IGNORE_UNKNOWN_ARCH", "-fno-stack-protector", "-I.", "-I" + str(obj),
            "-I" + str(inc), "-I" + str(inc / "vltstd"),
            "-ffile-prefix-map=" + str(inc.parent) + "=verilator",
            "-ffile-prefix-map=" + str(obj) + "=obj",
            "-ffile-prefix-map=" + str(Path.cwd()) + "=source"]


def link(board, objects, target):
    initial = (128 if board == "sparc_t1" else 32) * 1024 * 1024
    call("em++", "-O2", "--no-entry", "-Wl,--export-memory", "-sASSERTIONS=0", "-sWASM_BIGINT",
         "-sSTACK_SIZE=8388608", "-sINITIAL_MEMORY=" + str(initial), "-sALLOW_MEMORY_GROWTH=1",
         *["-Wl,--export=" + name for name in EXPORTS], *objects, "-o", target)


def build(board, out, obj, jobs, clang):
    expected = Path("verilator.version").read_text().strip()
    version = subprocess.check_output(["verilator", "--version"], text=True)
    if not version.startswith("Verilator " + expected + " "):
        raise ValueError("Expected Verilator " + expected + ", found " + version)
    inc = Path(subprocess.check_output(["verilator", "--getenv", "VERILATOR_ROOT"], text=True).strip()) / "include"
    if f'#define VERILATOR_VERSION "{expected} ' not in (inc / "verilated_config.h").read_text():
        raise ValueError("Wrong Verilator headers")
    prefix = MODELS[board][2]
    (obj / "guest.hpp").write_text(guest_header(board, Path("guest")))
    verilate(board, obj)
    cpp = compile_flags(obj, inc)
    pch = obj / "design.pch"
    call(*cpp, "-x", "c++-header", obj / (prefix + "__pch.h"), "-o", pch)
    if clang:
        # Optional fast path with the exact Clang used by this Emscripten SDK.
        cpp = [clang, *shlex.split(subprocess.check_output([*cpp, "--cflags"], text=True))]

    def compile_one(src):
        dest = obj / (src.stem + ".o")
        flags = ["-include-pch", pch] if src.parent == obj else []
        call(*cpp, *flags, "-c", src, "-o", dest)
        return dest

    units = [Path("adapter.cpp"), Path("compat.cpp"), inc / "verilated.cpp", inc / "verilated_threads.cpp"]
    units += sorted(obj.glob(prefix + "*.cpp"))
    print("Compiling", len(units), "translation units", flush=True)
    objects = []
    with concurrent.futures.ThreadPoolExecutor(max_workers=jobs) as pool:
        for result in pool.map(compile_one, units):
            objects.append(result)
            if len(objects) % 100 == 0:
                print(len(objects), "of", len(units), flush=True)
    link(board, objects, out / (board + "_verilator.wasm"))
    (out / "ports.json").write_text(port_directory(board, Path("pins.def").read_text()) + "\n")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output", type=Path)
    parser.add_argument("-j", "--jobs", type=int, default=2)
    parser.add_argument("--clang", help="Use the Emscripten SDK's clang++ executable directly")
    parser.add_argument("--assemble", action="store_true", help="Reassemble the small ROMs using LLVM")
    args = parser.parse_args()
    out = args.output.resolve()
    out.mkdir(parents=True, exist_ok=True)
    os.chdir(Path(__file__).resolve().parent)
    board = json.loads(Path("model.json").read_text())["id"]
    with tempfile.TemporaryDirectory(dir=out) as work:
        if args.assemble and board in GUESTS:
            assemble(board, Path("guest"), Path(work))
        build(board, out, Path(work), args.jobs, args.clang)
