"""Generate the browser's read-only probes and structural view from the build."""
import hashlib
import json
import re
from pathlib import Path

from verilator_hierarchy import hierarchy

HERE = Path(__file__).resolve().parent
WEB = HERE.parents[2]


def samples():
    ports = []
    for line in (HERE / "pins.def").read_text().splitlines():
        if line.startswith("PIN("):
            name, width = re.match(r"PIN\((\w+), (\d+),", line).groups()
            ports.append({"name": name, "direction": "out", "width": int(width)})
    return {"name": "system", "ports": ports}


def system_hierarchy(path):
    root = hierarchy(path, "system")
    expected = "cache ao486 iobus dma floppy ide0 ide1 joystick pit ps2 rtc sound uart1 uart2 mpu vga pic"
    found = {child["name"] for child in root["instances"]}
    missing = set(expected.split()) - found
    if missing:
        raise ValueError("Missing system.v instances: " + ", ".join(sorted(missing)))
    return root


def assets(build, archive):
    wasm = (build / "ao486_system.wasm").read_bytes()
    pins = json.dumps(samples(), separators=(",", ":")).encode()
    graph = json.dumps(system_hierarchy(build / "board.json"), separators=(",", ":")).encode()
    model = f"""// Generated from MiSTer system.v by tools/ao486/system/build.py.
export const ao486SystemModel = {{
  path: './assets/pkg/ao486_system.wasm',
  sha256: '{hashlib.sha256(wasm).hexdigest()}',
  pins: '{hashlib.sha256(pins).hexdigest()}',
  source: '{hashlib.sha256(archive).hexdigest()}'
}};
"""
    return {
        WEB / "assets/pkg/ao486_system.wasm": wasm,
        WEB / "assets/ao486/system_source.tar.gz": archive,
        WEB / "assets/ao486/system_ports.json": pins + b"\n",
        WEB / "assets/ao486/system_hierarchy.json": graph + b"\n",
        WEB / "app/components/ao486/system_model.ts": model.encode(),
    }
