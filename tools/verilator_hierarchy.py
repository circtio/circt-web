"""Extract browser component interfaces from Verilator's --json-only tree."""
from collections import Counter, defaultdict
import json
import re
import subprocess
from pathlib import Path

VERILATOR_VERSION = Path(__file__).with_name("verilator.version").read_text().strip()


def check_verilator(executable):
    version = subprocess.check_output([executable, "--version"], text=True).strip()
    if version.split()[:2] != ["Verilator", VERILATOR_VERSION]:
        raise ValueError(f"Verilator {VERILATOR_VERSION} required, found {version!r} via {executable}")
    root = subprocess.check_output([executable, "--getenv", "VERILATOR_ROOT"], text=True).strip()
    config = Path(root) / "include/verilated_config.h"
    match = re.search(r'^#define\s+VERILATOR_VERSION\s+"([^"\s]+)', config.read_text(), re.MULTILINE)
    if not match or match[1] != VERILATOR_VERSION:
        raise ValueError(f"Expected Verilator {VERILATOR_VERSION} headers at {config}. Check VERILATOR_ROOT.")


def hierarchy(path, top, *, max_depth=None):
    design = json.loads(Path(path).read_bytes())
    modules = {m["addr"]: m for m in design["modulesp"] if m["type"] == "MODULE"}
    table = next(t for t in design["miscsp"] if t["type"] == "TYPETABLE")
    types = {t["addr"]: t for t in table["typesp"]}
    directions = {"INPUT": "in", "OUTPUT": "out", "INOUT": "inout"}

    def span(bounds):
        a, b = map(int, bounds.strip("[]").split(":"))
        return abs(a - b) + 1

    def width(key):
        typ = types[key]
        kind = typ["type"]
        if kind == "BASICDTYPE":
            return span(typ.get("range", "0:0"))
        if kind == "STRUCTDTYPE":
            return sum(width(m["dtypep"]) for m in typ["membersp"])
        if kind in ("PACKARRAYDTYPE", "UNPACKARRAYDTYPE"):
            return span(typ["declRange"]) * width(typ["refDTypep"])
        if kind in ("ENUMDTYPE", "REFDTYPE"):
            return width(typ["refDTypep"])
        raise ValueError(f"Unsupported Verilator port type {kind}")

    def children(items, prefix=""):
        for child in items:
            if child["type"] == "CELL":
                yield prefix + child["name"], child
            elif child["type"] == "GENBLOCK":
                yield from children(child["itemsp"], prefix + child["name"] + ".")

    # The JSON tree preserves continuous assignments that Verilator used
    # to collapse. Recover direct parent and sibling links for the viewer.
    def writes(items):
        for node in items:
            if not isinstance(node, dict):
                continue
            if node.get("type") == "VARREF" and node["access"] != "RD":
                yield node["varp"]
            for value in node.values():
                if isinstance(value, list):
                    yield from writes(value)

    def wire_aliases(items, cells):
        drivers = Counter(writes(items))
        wires = {v["addr"] for v in items if v["type"] == "VAR" and v["direction"] == "NONE"
                 and v["varType"] == "WIRE" and drivers[v["addr"]] == 1}
        links = defaultdict(list)
        for block in items:
            if block.get("keyword") != "cont_assign":
                continue
            for stmt in block["stmtsp"]:
                if stmt["type"] != "ASSIGNW":
                    continue
                left, right = stmt["lhsp"][0], stmt["rhsp"][0]
                if (left["type"] == right["type"] == "VARREF" and left["varp"] in wires
                        and width(left["dtypep"]) == width(right["dtypep"])):
                    links[right["varp"]].append(left["varp"])

        # Follow only paths driven by a parent input or a single child output.
        # Keep the RTL names of local wires, including unresolved cycles.
        sources = {v["addr"]: v["name"] for v in items if v["type"] == "VAR" and v["direction"] == "INPUT"}
        sources.update({v["varp"]: v["name"] for _, cell in cells for pin in cell["pinsp"]
                        for v in pin["exprp"] if v["type"] == "VARREF" and v["access"] == "WR"
                        and drivers[v["varp"]] == 1})
        pending = list(sources)
        while pending:
            wire = pending.pop()
            for alias in links.get(wire, ()):
                if alias not in sources:
                    sources[alias] = sources[wire]
                    pending.append(alias)
        return sources

    def expand(name, module, depth, inst=None, aliases=None):
        ports = [v for v in module["stmtsp"] if v["type"] == "VAR" and v["direction"] != "NONE"]
        data = {"name": name, "module_name": module["origName"], "ports": [
            {"name": v["name"], "width": width(v["dtypep"]), "direction": directions[v["direction"]]}
            for v in ports
        ]}
        if inst is not None:
            # A slice or computed expression is never an alias for its inputs.
            direction = {v["addr"]: directions[v["direction"]] for v in ports}
            data["connections"] = [
                {"port_name": p["name"], "direction": direction[p["modVarp"]],
                 "signal": {"kind": "signal", "name": aliases.get(v["varp"], v["name"]),
                            "width": width(v["dtypep"])}}
                for p in inst["pinsp"] for v in p["exprp"] if v["type"] == "VARREF"
            ]
        if depth != max_depth:
            cells = list(children(module["stmtsp"]))
            if cells:
                wires = wire_aliases(module["stmtsp"], cells)
                data["instances"] = [expand(child, modules[cell["modp"]], depth + 1, cell, wires)
                                     for child, cell in cells]
        return data

    root = next(m for m in modules.values() if m["name"] == top)
    return expand(top, root, 0)
