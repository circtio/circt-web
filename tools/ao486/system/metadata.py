"""Generate the browser's read-only probes and structural view from the build."""
import hashlib
import json
import re
import xml.etree.ElementTree as ET
from pathlib import Path

from rtl.prepare import REVISION, cpu_source

HERE = Path(__file__).resolve().parent
WEB = HERE.parents[2]


def samples():
    ports = []
    for line in (HERE / "pins.def").read_text().splitlines():
        if line.startswith("PIN("):
            name, width = re.match(r"PIN\((\w+), (\d+),", line).groups()
            ports.append({"name": name, "direction": "out", "width": int(width)})
    return {"name": "system", "ports": ports}


def hierarchy(xml):
    design = ET.parse(xml).find("netlist")
    modules = {m.get("name"): m for m in design.findall("module")}
    types = {t.get("id"): t for t in design.find("typetable")}

    def width(key):
        typ = types[key]
        if typ.tag == "basicdtype":
            return abs(int(typ.get("left", 0)) - int(typ.get("right", 0))) + 1
        if typ.tag == "structdtype":
            return sum(width(m.get("sub_dtype_id")) for m in typ)
        size = width(typ.attrib["sub_dtype_id"])
        if typ.tag in ("packarraydtype", "unpackarraydtype"):
            a, b = [int(c.get("name").split("h")[-1], 16) for c in typ.find("range")]
            size *= abs(a - b) + 1
        return size

    def children(node, prefix=""):
        for child in node:
            if child.tag == "instance":
                yield cell(prefix + child.get("name"), child.get("defName"), child)
            if child.tag == "begin":
                yield from children(child, prefix + child.get("name", "") + ".")

    def cell(name, definition, inst=None):
        module = modules[definition]
        ports = [{"name": v.get("name"), "width": width(v.get("dtype_id")),
                  "direction": {"input": "in", "output": "out", "inout": "inout"}[v.get("dir")]}
                 for v in module.findall("var[@dir]")]
        data = {"name": name, "module_name": module.get("origName"), "ports": ports}
        if inst is not None:
            # A sliced or combined expression is not an alias for its inputs.
            data["connections"] = [
                {"port_name": p.get("name"), "direction": p.get("direction"),
                 "signal": {"kind": "signal", "name": v.get("name"), "width": width(v.get("dtype_id"))}}
                for p in inst.findall("port") for v in p.findall("varref")
            ]
        nodes = list(children(module))
        if nodes:
            data["instances"] = nodes
        return data

    root = cell("system", "system")
    expected = "cache ao486 iobus dma floppy ide0 ide1 joystick pit ps2 rtc sound uart1 uart2 mpu vga pic"
    found = {child["name"] for child in root["instances"]}
    missing = set(expected.split()) - found
    if missing:
        raise ValueError("Missing system.v instances: " + ", ".join(sorted(missing)))
    return root


# Relative to tools/ao486 and the workspace. Neither generated model file
# nor the corresponding-source archive participates in its own identity.
WEB_INPUTS = ["raised_cpu.rb"] + ["system/" + name for name in (
    "build.py", "metadata.py", "source.py", "rtl/prepare.py", "rtl/memories.sv",
    "board.hpp", "devices.hpp", "activity.hpp", "compat.cpp", "wasm.cpp", "pins.def", "probes.vlt")]
LOADER = "examples/ao486/utilities/runners/runtime_design.rb"


def hashes(directory, files):
    return {name: hashlib.sha256((directory / name).read_bytes()).hexdigest() for name in files}


def cpu_record(build):
    files = (build / "files.f").read_text().splitlines()
    if files.count("ao486.sv") != 1 or any(cpu_source(Path(name)) or name.startswith("+") for name in files):
        raise ValueError("Only the raised CPU may enter the full-system web build")
    record = json.loads((build / "cpu.json").read_text())
    if ([record.get(key) for key in ("top", "frontend", "lowering")] != ["ao486", "ruby", "firrtl"]
            or record.get("verilog") != hashlib.sha256((build / "ao486.sv").read_bytes()).hexdigest()):
        raise ValueError("CPU provenance does not match the generated Verilog")
    return record


def provenance(build, workspace):
    files = (build / "files.f").read_text().splitlines()
    return {"top": "system", "reference": REVISION, "cpu": cpu_record(build),
            "abi": {"web": hashes(HERE.parent, WEB_INPUTS),
                    "workspace": hashes(workspace, [LOADER]),
                    "generated": hashes(build, ["files.f", "probes.vlt", *files])}}


def assets(build, archive, record):
    wasm = (build / "ao486_system.wasm").read_bytes()
    pins = json.dumps(samples(), separators=(",", ":")).encode()
    graph = json.dumps(hierarchy(build / "board.xml"), separators=(",", ":")).encode() + b"\n"
    record["abi"]["ports"] = hashlib.sha256(pins + b"\n").hexdigest()
    receipt = (json.dumps(record, indent=2) + "\n").encode()
    model = f"""// Generated from MiSTer system.v and the raised Ruby CPU by tools/ao486/system/build.py.
export const ao486SystemModel = {{
  path: './assets/pkg/ao486_system.wasm',
  sha256: '{hashlib.sha256(wasm).hexdigest()}',
  pins: '{hashlib.sha256(pins).hexdigest()}',
  hierarchy: '{hashlib.sha256(graph).hexdigest()}',
  provenance: '{hashlib.sha256(receipt).hexdigest()}',
  source: '{hashlib.sha256(archive).hexdigest()}'
}};
"""
    return {
        WEB / "assets/pkg/ao486_system.wasm": wasm,
        WEB / "assets/ao486/system_source.tar.gz": archive,
        WEB / "assets/ao486/system_provenance.json": receipt,
        WEB / "assets/ao486/system_ports.json": pins + b"\n",
        WEB / "assets/ao486/system_hierarchy.json": graph,
        WEB / "app/components/ao486/system_model.ts": model.encode(),
    }
