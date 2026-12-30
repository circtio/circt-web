"""Reproducible corresponding source for the shipped full-system WebAssembly."""
import gzip
from io import BytesIO
from pathlib import Path
import tarfile

from verilator_hierarchy import VERILATOR_VERSION
from metadata import HERE, WEB
from rtl.prepare import REVISION, sources


def source_archive(reference):
    # Include the original assembly inputs and preparation script. Exclude
    # the FPGA platform, compiled releases, BIOS ROMs and all disk images.
    files = {Path("LICENSE"): WEB / "LICENSE"}
    for name in ("tools/verilator.version", "tools/verilator_hierarchy.py"):
        files[Path(name)] = WEB / name
    for pattern in ("*.hpp", "*.cpp", "*.py", "*.def", "*.vlt", "rtl/*.sv", "rtl/*.py",
                    "rtl/README.md", "test/*.cpp", "test/*.sv", "test/*.py"):
        for path in HERE.glob(pattern):
            files[path.relative_to(WEB)] = path
    license_dir = WEB / "assets/ao486"
    for path in [license_dir / "LICENSE", *(license_dir / "system_licenses").glob("*.txt")]:
        files[path.relative_to(WEB)] = path
    original = set(sources(reference))
    original.update([Path("LICENSE"), Path("files.qip"), Path("rtl/ao486/startup_default.v")])
    original.update(p.relative_to(reference) for p in (reference / "rtl/ao486/autogen").glob("*.v"))
    original.update(p.relative_to(reference) for p in (reference / "rtl").rglob("*.qip")
                    if not p.relative_to(reference).parts[1].startswith("pll"))
    for path in original:
        files[Path("reference") / path] = reference / path

    instructions = f"""Full ao486 system.v simulation, from MiSTer-devel/ao486_MiSTer {REVISION}
See assets/ao486/system_licenses/NOTICE.txt, assets/ao486/LICENSE, LICENSE
and tools/ao486/system/rtl/README.md for source and licensing notes.

Use Python 3.9+, GHDL 5.0.1 with synthesis support, Verilator {VERILATOR_VERSION} and
Emscripten 3.1.69. Run from the extracted ao486-system/ directory.

python3 tools/ao486/system/build.py --reference reference --wasm

The standalone module is assets/pkg/ao486_system.wasm. For native use
--native with a C++17 compiler and Make. No ROM or disk is needed to
build the standard models. The --test flag runs the pin and hardware tests.

For faster native execution, use --pgo --software DIR with Clang, its
profile runtime and matching llvm-profdata. This optional build trains on
450000 clocks using local rom/boot0.rom, rom/boot1.rom and
bin/msdos622_boot.img under DIR. These files are not part of the archive.
"""
    output = BytesIO()
    with gzip.GzipFile(fileobj=output, mode="wb", filename="", mtime=0) as stream, \
            tarfile.open(mode="w", fileobj=stream) as archive:
        def add(name, data):
            info = tarfile.TarInfo("ao486-system/" + str(name))
            info.size = len(data)
            archive.addfile(info, BytesIO(data))

        add("BUILD.txt", instructions.encode())
        for name, path in sorted(files.items()):
            add(name, path.read_bytes())
    return output.getvalue()
