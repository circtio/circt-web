#!/usr/bin/env python3
"""Install a verified model, port directory, structural overview and source."""
import argparse
import gzip
import hashlib
import json
from pathlib import Path
import re
import shutil
import tarfile

from hierarchy import hierarchy
from rebuild import MODELS, port_directory
from stage import WEB, HERE, digest, typed_pipeline, web_inputs


def archive(src, target):
    with target.open("wb") as raw, gzip.GzipFile(fileobj=raw, mode="wb", filename="", mtime=0, compresslevel=6) as gz:
        with tarfile.open(fileobj=gz, mode="w", format=tarfile.PAX_FORMAT) as tar:
            for file in sorted(src.rglob("*")):
                if not file.is_file():
                    continue
                record = tarfile.TarInfo("processor/" + str(file.relative_to(src)))
                record.size = file.stat().st_size
                record.mode = 0o755 if file.stat().st_mode & 0o111 else 0o644
                with file.open("rb") as data:
                    tar.addfile(record, data)


def workspace_inputs(source, board):
    design = "raised" if board == "sparc_t1" else "system"
    root = source / "example" / design
    files = {p.relative_to(root).as_posix(): digest(p) for p in root.rglob("*") if p.is_file()}
    if not any(name.endswith(".rb") for name in files):
        raise ValueError("No editable design")
    data = json.dumps(files, sort_keys=True, separators=(",", ":")).encode()
    drivers = {}
    if board == "boom":
        drivers["simulation/board.sv"] = digest(source / "rtl/board.sv")
    if board == "nvdla":
        guest = source / "guest"
        for file in sorted(guest.rglob("*")):
            if file.is_file():
                drivers["simulation/" + file.relative_to(guest).as_posix()] = digest(file)
    if board == "sparc_t1":
        for file in sorted((source / "simulation").rglob("*.hpp")) + [source / "simulation/l2/raised.vlt"]:
            drivers[file.relative_to(source).as_posix()] = digest(file)
    return dict(design=design, sha256=hashlib.sha256(data).hexdigest(), drivers=drivers)


def install(source, compiled):
    record = json.loads((source / "model.json").read_bytes())
    board = record["id"]
    if board not in MODELS or record["web"] != web_inputs(board):
        raise ValueError("Processor sources changed after staging")
    typed_pipeline(record, Path(MODELS[board][1]).stem)
    expected = (source / "SHA256SUMS").read_text()
    paths = sorted(p for p in source.rglob("*") if p.is_file() and p != source / "SHA256SUMS")
    if expected != "".join(f"{digest(p)}  {p.relative_to(source)}\n" for p in paths):
        raise ValueError("The source directory changed after staging")
    wasm = compiled / (board + "_verilator.wasm")
    binary = wasm.read_bytes()
    if not binary.startswith(b"\0asm") or re.search(rb"/(?:home|workspace|tmp|Users)/", binary):
        raise ValueError("Unexpected binary or local paths in build")
    ports = port_directory(board, (source / "pins.def").read_text())
    if (compiled / "ports.json").read_text() != ports + "\n":
        raise ValueError("Pin directory differs from the build")
    graph = hierarchy(source / "rtl" / (record["design"] + ".fir"), json.loads(ports))

    dest = WEB / "assets/processors" / board
    dest.mkdir(exist_ok=True, parents=True)
    archive(source, dest / "source.tar.gz")
    shutil.copyfile(wasm, WEB / "assets/pkg" / wasm.name)
    shutil.copyfile(compiled / "ports.json", dest / "ports.json")
    (dest / "hierarchy.json").write_text(json.dumps(graph, separators=(",", ":")) + "\n")
    files = [source / "NOTICE", *sorted(source.glob("LICENSE*")), *sorted(source.glob("COPYING*"))]
    record["notices"] = {f.name: digest(f) for f in files}
    for f in files:
        shutil.copyfile(f, dest / f.name)
    # Plain text lets a browser show the guest without a toolchain.
    for f in (source / "guest").iterdir():
        if (f.suffix == ".s" and f.name != "diag.s") or f.name in ("layer.hpp", "mnist.hpp"):
            shutil.copyfile(f, dest / (f.name + ".txt"))
    helpers = ["hierarchy.py", "stage.py", "package.py"]
    if board == "sparc_t1":
        helpers.extend(["chip8.rb", "record.py"])
    record["workspace"] = workspace_inputs(source, board)
    record["packaging"] = {name: digest(HERE / name) for name in helpers}
    record["assets"] = dict(path="./assets/pkg/" + wasm.name, sha256=digest(wasm),
                            pins=hashlib.sha256(ports.encode()).hexdigest(),
                            hierarchy=digest(dest / "hierarchy.json"), source=digest(dest / "source.tar.gz"))
    (dest / "provenance.json").write_text(json.dumps(record, indent=2) + "\n")
    print("Installed", board, len(binary), "bytes")


def bindings():
    records = {}
    for board in MODELS:
        file = WEB / "assets/processors" / board / "provenance.json"
        if not file.is_file():
            print("Install the remaining processors before updating the app bindings")
            return
        records[board] = dict(json.loads(file.read_bytes())["assets"], provenance=digest(file))
    ts = WEB / "app/components/processors/models.ts"
    ts.write_text("// Generated by tools/processors/package.py.\nexport const processorModels = " +
                  json.dumps(records, indent=2) + " as const;\n")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path)
    parser.add_argument("compiled", type=Path)
    args = parser.parse_args()
    install(args.source, args.compiled)
    bindings()
