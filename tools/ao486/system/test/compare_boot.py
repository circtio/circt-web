#!/usr/bin/env python3
"""Compare two full MS-DOS boots using the MiSTer CPU and the raised Ruby CPU."""

import argparse
import hashlib
import json
import os
from pathlib import Path
import subprocess
import sys

STAGES = ("reset", "floppy", "dos", "startup_wait", "command", "prompt", "ver", "echo")
OBSERVATIONS = ("cycles", "pc", "ddr_reads", "ddr_writes", "vga_writes", "frames", "irqs",
                "irq1", "irq6", "config_ticks", "dma_bytes", "sectors", "floppy_errors",
                "keys", "screen_fnv32")


def observations(output):
    rows = [json.loads(line) for line in output.splitlines()]
    if tuple(row.get("stage") for row in rows) != STAGES:
        raise ValueError("Missing or out-of-order guest milestones")
    for row in rows:
        if any(type(row.get(name)) is not int for name in OBSERVATIONS):
            raise ValueError(f"Missing or invalid observation at {row['stage']}")
        # The host time and simulation rate vary with compiler and CPU load.
        row.pop("elapsed_ms", None)
        row.pop("hz", None)
    return rows


def boot(binary, software, wait):
    command = [binary, "--benchmark", "--software", software]
    if wait:
        command.append("--no-startup-key")
    run = subprocess.run(command, capture_output=True, text=True)
    if run.returncode:
        raise RuntimeError(f"Failed to boot {binary}\n{run.stderr[-2048:]}")
    return run


def compare(reference, candidate):
    left = observations(reference.stdout)
    right = observations(candidate.stdout)
    for original, raised in zip(left, right):
        for name in sorted(original.keys() | raised.keys()):
            if name not in original or name not in raised or original[name] != raised[name]:
                raise ValueError(f"{original['stage']} {name} differs: {original.get(name)} vs {raised.get(name)}")
    if not reference.stderr.strip() or reference.stderr != candidate.stderr:
        raise ValueError("The final VGA text screens are missing or differ")


def main():
    web = Path(__file__).resolve().parents[4]
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--build-dir", type=Path, default=web / "build/verilator/ao486-system")
    parser.add_argument("--workspace", type=Path, default=os.getenv("CIRCT_WORKSPACE_ROOT", web.parent.parent))
    parser.add_argument("--no-startup-key", action="store_true", help="wait for the original DOS timer")
    args = parser.parse_args()
    reference = args.build_dir / "reference-cpu/native/ao486-system"
    candidate = args.build_dir / "native/ao486-system"
    if hashlib.sha256(reference.read_bytes()).digest() == hashlib.sha256(candidate.read_bytes()).digest():
        parser.error("Expected different reference and raised executables")
    software = args.workspace / "examples/ao486/software"
    original = boot(reference, software, args.no_startup_key)
    raised = boot(candidate, software, args.no_startup_key)
    compare(original, raised)
    print("All guest milestones and the final VGA text agree.", file=sys.stderr)
    # This is directly consumable by bench/ao486_dos_bench.ts --compare.
    sys.stdout.write(raised.stdout)


if __name__ == "__main__":
    main()
