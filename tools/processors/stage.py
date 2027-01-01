#!/usr/bin/env python3
"""Collect a standalone, rebuildable source tree for a processor WASM module."""
import argparse
import hashlib
import json
from pathlib import Path
import shutil
import tempfile

from rebuild import MODELS, assemble

HERE = Path(__file__).resolve().parent
WEB = HERE.parents[1]
COMMON = ("adapter.cpp", "compat.cpp", "rebuild.py", "BUILD.txt", "LICENSE.runtime", "../verilator.version")


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def web_inputs(board):
    files = [HERE / name for name in COMMON] + sorted((HERE / board).iterdir())
    return {str(p.relative_to(HERE)): digest(p) for p in files if p.is_file()}


def typed_pipeline(record, name):
    pipeline = {key: record.get(key) for key in ("frontend", "construction", "lowering")}
    if (record.get("design") != name or
            pipeline != dict(frontend="ruby", construction="circt.construction.v2", lowering="firrtl")):
        raise ValueError(f"{name} requires a typed Ruby export through FIRRTL")
    return pipeline


def stage(board, ws, export, chip8, root):
    example = ws / "examples" / board
    local = HERE / board
    t1 = board == "sparc_t1"
    design = "raised" if t1 else "system"
    report = "import_report.json" if t1 else "hierarchy.json"
    info = json.loads((example / design / report).read_bytes())
    rtl = MODELS[board][1]
    name = Path(rtl).stem
    if info["top"] != name:
        raise ValueError("Processor export does not match the configured top")
    receipt = json.loads((export / "provenance.json").read_bytes())
    pipeline = typed_pipeline(receipt, name)
    if t1 and not chip8:
        raise ValueError("T1 needs the output of chip8.rb via --chip8")
    root.mkdir(parents=True, exist_ok=False)
    guest = root / "guest"
    guest.mkdir()
    (root / "rtl").mkdir()
    for file in (rtl, name + ".fir"):
        staged = root / "rtl" / file
        shutil.copyfile(export / file, staged)
        if digest(staged) != receipt["rtl"].get(file):
            raise ValueError(f"Exported {file} does not match the Ruby build")
    if board == "boom":
        shutil.copyfile(example / "simulation/board.sv", root / "rtl/board.sv")
        shutil.copyfile(example / "reference/PROVENANCE.txt", root / "PROVENANCE.txt")

    shutil.copytree(example / design, root / "example" / design)
    shutil.copytree(example / "utilities", root / "example/utilities")
    shutil.copyfile(example / "README.md", root / "example/README.md")
    for f in example.glob("LICENSE*"):
        shutil.copyfile(f, root / f.name)
        shutil.copyfile(f, root / "example" / f.name)
    if board.startswith("sparc"):
        license = "GPLv2_License_OpenSPARC" + board[-2:].upper() + ".txt"
        shutil.copyfile(example / license, root / "COPYING")
        shutil.copyfile(example / license, root / "example" / license)
        reference = example / "reference"
        if t1:
            reference /= "OpenSPARCT1.1.7"
        shutil.copyfile(reference / "THIRDPARTYLICENSEREADME.txt", root / "THIRDPARTYLICENSEREADME.txt")
    shutil.copyfile(ws / "LICENSE", root / "LICENSE.workspace")
    shutil.copyfile(WEB / "LICENSE", root / "LICENSE.web")
    for f in [HERE / name for name in COMMON] + sorted(local.iterdir()):
        if f.is_file():
            shutil.copyfile(f, (guest if f.suffix == ".s" else root) / f.name)

    if t1:
        for f in ("program.txt", "load.txt", "image/diagnostic.json"):
            shutil.copyfile(chip8 / f, guest / Path(f).name)
        source = guest / "tso_false_sharing_8c_veryshort.s"
        # Midas appends a newline to its private input before assembly.
        assembled = chip8 / "image/diag.s"
        if (source.read_bytes() != (reference / "verif/diag/assembly/tso_diags" / source.name).read_bytes()
                or assembled.read_bytes() not in (source.read_bytes(), source.read_bytes() + b"\n")):
            raise ValueError("T1 guest source differs from diagnostic")
        shutil.copyfile(assembled, guest / "diag.s")
        shutil.copytree(reference / "verif/diag/assembly/include", guest / "include")
        shutil.copytree(example / "simulation", root / "simulation")
        shutil.copytree(example / "tools/diagnostics", root / "example/tools/diagnostics")
        shutil.copyfile(HERE / "chip8.rb", root / "chip8.rb")
        (root / "common/processor").mkdir(parents=True)
        shutil.copyfile(ws / "examples/common/processor/ruby_export.rb", root / "common/processor/ruby_export.rb")
    elif board == "nvdla":
        (guest / "mnist").mkdir()
        for driver in ("accelerator.hpp", "layer.hpp", "mnist.hpp", "mnist/images.inc",
                       "mnist/weights.inc", "mnist/shifts.inc", "mnist/indices.inc"):
            shutil.copyfile(example / "simulation" / driver, guest / driver)
    else:
        with tempfile.TemporaryDirectory() as tmp:
            assemble(board, guest, Path(tmp))

    guest_files = guest.rglob("*") if board == "nvdla" else guest.iterdir()
    record = dict(id=board, top=MODELS[board][0], design=name,
                  revision=info["reference" if t1 else "revision"],
                  **pipeline, verilator=(root / "verilator.version").read_text().strip(),
                  rtl={p.name: digest(p) for p in sorted((root / "rtl").iterdir())},
                  guest={p.relative_to(guest).as_posix(): digest(p) for p in sorted(guest_files) if p.is_file()},
                  web=web_inputs(board))
    (root / "model.json").write_text(json.dumps(record, indent=2) + "\n")
    paths = sorted(p for p in root.rglob("*") if p.is_file())
    (root / "SHA256SUMS").write_text("".join(f"{digest(p)}  {p.relative_to(root)}\n" for p in paths))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("board", choices=MODELS)
    parser.add_argument("output", type=Path)
    parser.add_argument("--workspace", type=Path, required=True)
    parser.add_argument("--export", dest="export", type=Path, required=True)
    parser.add_argument("--chip8", type=Path)
    args = parser.parse_args()
    stage(args.board, args.workspace, args.export, args.chip8, args.output)
