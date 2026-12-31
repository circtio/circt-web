"""Reproducible corresponding source for the shipped full-system WebAssembly."""
import gzip
import hashlib
import json
from io import BytesIO
from pathlib import Path
import tarfile

from verilator_hierarchy import VERILATOR_VERSION
from metadata import HERE, LOADER, WEB, cpu_record
from rtl.prepare import REVISION, check_revision, sources


# SHA-256 over the sorted files of the pinned HDL and Quartus project.
# Check raw bytes both before staging and when filling the archive. A
# submodule at the expected HEAD can still have locally edited sources.
REFERENCE_SHA256 = "46d06849a619b1fcf8f8152ea3bad0b810d0e03df75d9c97b746331b5d58d516"


def original_files(reference):
    original = set(sources(reference))
    original.update([Path("LICENSE"), Path("files.qip"), Path("rtl/ao486/startup_default.v")])
    original.update(p.relative_to(reference) for p in (reference / "rtl/ao486/autogen").glob("*.v"))
    original.update(p.relative_to(reference) for p in (reference / "rtl").rglob("*.qip")
                    if not p.relative_to(reference).parts[1].startswith("pll"))
    return {path: (reference / path).read_bytes() for path in sorted(original)}


def source_digest(files):
    hashes = {str(name): hashlib.sha256(data).hexdigest() for name, data in files.items()}
    return hashlib.sha256(json.dumps(hashes, separators=(",", ":")).encode()).hexdigest()


def reference_inputs(reference):
    check_revision(reference)
    files = original_files(reference)
    digest = source_digest(files)
    if digest != REFERENCE_SHA256:
        raise ValueError(f"Expected unmodified board sources at {REVISION}, found digest {digest}")
    return files


def source_archive(reference, workspace, build):
    # Include the original assembly inputs and preparation script. Exclude
    # the FPGA platform, compiled releases, BIOS ROMs and all disk images.
    files = {Path("LICENSE"): WEB / "LICENSE"}
    for name in ("tools/verilator.version", "tools/verilator_hierarchy.py"):
        files[Path(name)] = WEB / name
    for pattern in ("*.hpp", "*.cpp", "*.py", "*.def", "*.vlt", "rtl/*.sv", "rtl/*.py",
                    "rtl/README.md", "test/*.cpp", "test/*.sv", "test/*.py"):
        for path in HERE.glob(pattern):
            files[path.relative_to(WEB)] = path
    for name in ("tools/ao486/raised_cpu.rb", "tools/raised_board.rb"):
        files[Path(name)] = WEB / name
    files[Path(LOADER)] = workspace / LOADER
    # Include the editable inputs as well as the exact translation used by
    # Verilator. The generated SV is evidence, never the rebuild input.
    package = Path("examples/ao486/raised")
    root = workspace / package
    inputs = sorted(str(p.relative_to(root)) for p in root.rglob("*.rb"))
    inputs.append("import_report.json")
    if (root / "source_manifest.json").is_file():
        inputs.append("source_manifest.json")
    for name in inputs:
        files[package / name] = root / name
    for name in ("ao486.sv", "cpu.json"):
        files[Path("derived") / name] = build / name
    license_dir = WEB / "assets/ao486"
    for path in [license_dir / "LICENSE", *(license_dir / "system_licenses").glob("*.txt")]:
        files[path.relative_to(WEB)] = path
    original = reference_inputs(reference)
    # Read once. The exact bytes validated here are the ones written to tar.
    contents = {name: path.read_bytes() for name, path in sorted(files.items())}
    record = cpu_record(build)
    if source_digest({name: contents[package / name] for name in inputs}) != record["ruby"]:
        raise ValueError("CPU Ruby source changed during board compilation")
    if (json.loads(contents[Path("derived/cpu.json")]) != record
            or hashlib.sha256(contents[Path("derived/ao486.sv")]).hexdigest() != record["verilog"]):
        raise ValueError("CPU output changed during source packaging")

    instructions = f"""Full ao486 system.v simulation, from MiSTer-devel/ao486_MiSTer {REVISION}
See assets/ao486/system_licenses/NOTICE.txt, assets/ao486/LICENSE, LICENSE
and tools/ao486/system/rtl/README.md for source and licensing notes.

Use Python 3.9+, GHDL 5.0.1 with synthesis support, Verilator {VERILATOR_VERSION},
Emscripten 4.0.12, Ruby 3.3.9 and CIRCT firtool-1.162.0. From the parent
directory of ao486-system/ check out the SDK and its dependencies.

git clone https://github.com/circtio/circt-host.git
git -C circt-host checkout --detach 06a4714101fae26d115e00d7d176616720964d5a
git clone https://github.com/circtio/circt-runtime.git
git -C circt-runtime checkout --detach 173071bb2db074ad3d11370dc509049cd7c57894
git clone https://github.com/circtio/circt-rb.git
git -C circt-rb checkout --detach acea6c81e0d7f67bd31065000eccd4fc76f20c2e

Follow circt-rb/README.md for native prerequisites and CIRCT_ROOT.
(cd circt-rb && bundle install)
export BUNDLE_GEMFILE="$PWD/circt-rb/Gemfile"
cd ao486-system
python3 tools/ao486/system/build.py --workspace . --reference reference --wasm

This compiles examples/ao486/raised from the archive. The files under
derived/ document the original build. They do not replace the Ruby sources.
For a native baseline with the Quartus CPU use --native --reference-cpu.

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
        for name, data in contents.items():
            add(name, data)
        for name, data in original.items():
            add(Path("reference") / name, data)
    return output.getvalue()
