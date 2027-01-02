"""Extract a bounded structural view from the workspace's flat FIRRTL emitter.

The browser runs the entire exported design. The hierarchy tab displays
the top two instance levels, direct connections and the board probes. It
does not treat expressions, slices or submodule state as live aliases.
"""
import re


def _modules(lines):
    modules = {}
    current = None
    for line in lines:
        if line.startswith("  ") and not line.startswith("   "):
            header = re.fullmatch(r"  (?:public )?(?:module|extmodule) (\w+):(?: @\[.*\])?", line.rstrip())
            current = None
            if header:
                current = modules[header[1]] = {"ports": [], "instances": [], "connect": {}}
        if current is None:
            continue
        if line.startswith(("    input ", "    output ")):
            port = re.match(r"    (input|output) (\w+): (?:[US]Int<(\d+)>|Clock|AsyncReset|Reset)\s", line)
            if not port:
                raise ValueError("Unexpected FIRRTL port " + line[:120])
            current["ports"].append(dict(name=port[2], direction=port[1][:-3], width=int(port[3] or 1)))
        elif line.startswith("    inst "):
            _, name, _, module, *_ = line.split()
            current["instances"].append((name, module))
        elif line.startswith("    connect "):
            match = re.fullmatch(r"    connect ([\w.]+), ([\w.]+)(?: @.*)?", line.rstrip())
            if match:
                current["connect"][match[1]] = match[2]
    return modules


def hierarchy(fir, pins):
    top = fir.stem
    with fir.open(encoding="utf-8") as lines:
        modules = _modules(lines)

    # Preserve real DUT ports. Qualify the two names that conflict with
    # sampled board counters (e.g. the instantaneous T2 picked mask).
    probes = {p["name"]: p["width"] for p in pins["ports"]}
    aliases = {p["name"]: "dut_" + p["name"] for p in modules[top]["ports"]
               if p["name"] in probes and p["name"] != "enabled"}

    def expand(name, module, depth):
        spec = modules[module]
        rename = aliases if depth == 0 else {}
        ports = [{**p, "name": rename.get(p["name"], p["name"])} for p in spec["ports"]]
        node = dict(name=name, module_name=module, ports=ports)
        if depth == 2:
            return node
        edges = spec["connect"]
        sources = {p["name"]: p["width"] for p in spec["ports"] if p["direction"] == "in"}
        for child, kind in spec["instances"]:
            for p in modules[kind]["ports"]:
                if p["direction"] == "out":
                    sources[child + "." + p["name"]] = p["width"]

        def direct(target, width):
            seen = set()
            while target in edges and target not in seen:
                seen.add(target)
                target = edges[target]
            if sources.get(target) == width:
                return dict(kind="signal", name=rename.get(target, target), width=width)

        node["assigns"] = []
        for p in spec["ports"]:
            if p["direction"] == "out" and (source := direct(p["name"], p["width"])):
                node["assigns"].append(dict(target=rename.get(p["name"], p["name"]), expr=source))
        node["instances"] = []
        for child, kind in spec["instances"]:
            instance = expand(child, kind, depth + 1)
            instance["connections"] = []
            for p in instance["ports"]:
                if p["direction"] == "in" and (source := direct(child + "." + p["name"], p["width"])):
                    instance["connections"].append(dict(port_name=p["name"], direction="in", signal=source))
            node["instances"].append(instance)
        return node

    root = expand(top, top, 0)
    root["nets"] = [dict(name=name, width=width) for name, width in probes.items() if name != "enabled"]
    return root
