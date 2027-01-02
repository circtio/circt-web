"""Test rebuild inputs with no workspace, Verilator or Emscripten installation."""
import hashlib
import json
from pathlib import Path
import sys
import tarfile
import tempfile
import unittest

HERE = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(HERE))

from hierarchy import hierarchy
from rebuild import MODELS, guest_header, port_directory
from stage import WEB, stage, web_inputs

NVDLA_GUEST = {"accelerator.hpp", "layer.hpp", "mnist.hpp", "mnist/weights.inc",
               "mnist/shifts.inc", "mnist/images.inc", "mnist/indices.inc"}


class ProcessorSources(unittest.TestCase):
    def test_nvdla_uses_the_host_register_program(self):
        self.assertEqual(MODELS["nvdla"][:2], ("NV_nvdla", "NV_nvdla.sv"))
        self.assertEqual(guest_header("nvdla", Path("guest")), "")

    def test_staging_nvdla_preserves_the_rtl_top(self):
        with tempfile.TemporaryDirectory() as folder:
            ws = Path(folder)
            example = ws / "examples/nvdla"
            for name in ("system", "simulation", "utilities"):
                (example / name).mkdir(parents=True)
            (example / "system/hierarchy.json").write_text('{"top":"NV_nvdla","revision":"test"}')
            (example / "README.md").touch()
            (example / "simulation/mnist").mkdir()
            for name in NVDLA_GUEST:
                (example / "simulation" / name).write_text(name)
            for name in ("LICENSE", "NV_nvdla.fir", "NV_nvdla.sv"):
                (ws / name).touch()
            root = ws / "source"
            record = dict(design="NV_nvdla", frontend="ruby", construction="circt.construction.v1",
                          lowering="firrtl", rtl={name: hashlib.sha256(b"").hexdigest()
                                                 for name in ("NV_nvdla.fir", "NV_nvdla.sv")})
            receipt = ws / "provenance.json"
            receipt.write_text(json.dumps(record))
            with self.assertRaisesRegex(ValueError, "typed Ruby"):
                stage("nvdla", ws, ws, None, root)
            record["construction"] = "circt.construction.v2"
            receipt.write_text(json.dumps(record))
            (ws / "NV_nvdla.sv").write_text("changed")
            with self.assertRaisesRegex(ValueError, "NV_nvdla.sv"):
                stage("nvdla", ws, ws, None, ws / "invalid")
            (ws / "NV_nvdla.sv").write_text("")
            stage("nvdla", ws, ws, None, root)
            info = json.loads((root / "model.json").read_bytes())
            self.assertEqual(info["construction"], "circt.construction.v2")
            self.assertEqual(info["design"], "NV_nvdla")
            self.assertEqual(set(info["guest"]), NVDLA_GUEST)
            self.assertIn(info["design"] + ".fir", info["rtl"])

    def test_rom_word_order(self):
        with tempfile.TemporaryDirectory() as folder:
            src = Path(folder)
            for name in ("t2", "boom", "a2o-serial", "a2o-split"):
                (src / (name + ".bin")).write_bytes(bytes(range(1, 9)))
            self.assertIn("0x4030201, 0x8070605", guest_header("boom", src))
            self.assertIn("0x102030405060708", guest_header("sparc_t2", src))
            self.assertIn("0x1020304, 0x5060708", guest_header("a2o", src))
            (src / "boom.bin").write_bytes(bytes(3))
            with self.assertRaises(ValueError):
                guest_header("boom", src)

    def test_probe_order_and_width(self):
        with self.assertRaises(ValueError):
            port_directory("boom", "PIN(pc, 64)")
        with self.assertRaises(ValueError):
            port_directory("boom", "PIN(count, 8)\nPIN(count, 4)")
        for board in MODELS:
            pins = json.loads(port_directory(board, (HERE / board / "pins.def").read_text()))
            self.assertEqual([p["name"] for p in pins["ports"][:2]], ["cycles", "status"])

    def test_hierarchy_only_follows_direct_connections(self):
        with tempfile.TemporaryDirectory() as folder:
            fir = Path(folder) / "Chip.fir"
            fir.write_text("""FIRRTL version 7.0.0
circuit Chip:
  public module Unit: @[cells/unit.rb 15:3]
    input i: UInt<8>
    output o: UInt<8>
  public module Chip: @[generated board/chip.rb 23:1]
    input a: UInt<8> @[chip.rb 24:1]
    output status: UInt<8>
    inst left of Unit @[chip.rb 27:1]
    inst right of Unit
    inst third of Unit
    connect left.i, a @[chip.rb 29:4]
    connect wire, left.o
    connect right.i, wire
    connect third.i, not(a)
    connect status, right.o
""")
            design = hierarchy(fir, {"ports": [{"name": "status", "width": 2}]})
            left, right, third = design["instances"]
            self.assertEqual("a", left["connections"][0]["signal"]["name"])
            self.assertEqual("left.o", right["connections"][0]["signal"]["name"])
            self.assertEqual([], third["connections"])
            self.assertEqual("dut_status", design["assigns"][0]["target"])
            self.assertEqual("right.o", design["assigns"][0]["expr"]["name"])

    def test_archives(self):
        for board in MODELS:
            with self.subTest(board=board):
                self.verify_archive(board)

    def verify_archive(self, board):
        base = WEB / "assets/processors" / board
        info = json.loads((base / "provenance.json").read_bytes())
        self.assertEqual(info["design"], Path(MODELS[board][1]).stem)
        self.assertEqual(info["web"], web_inputs(board))
        self.assertEqual(info["construction"], "circt.construction.v2")
        digests = {}
        with tarfile.open(base / "source.tar.gz", "r|gz") as tar:
            for member in tar:
                self.assertTrue(member.isfile() and member.name.startswith("processor/"))
                name = member.name[len("processor/"):]
                self.assertNotIn("..", Path(name).parts)
                self.assertNotIn(name, digests)
                raw = tar.extractfile(member).read()
                if name == "model.json":
                    self.assertEqual(json.loads(raw)["construction"], info["construction"])
                if name == "rtl/" + info["design"] + ".fir":
                    self.assertTrue(raw.startswith(b"FIRRTL version 7."))
                if name == "SHA256SUMS":
                    manifest = raw.decode()
                else:
                    digests[name] = hashlib.sha256(raw).hexdigest()
        self.assertEqual(manifest, "".join(f"{digests[n]}  {n}\n" for n in sorted(digests, key=Path)))
        inputs = info["workspace"]
        design = "example/" + inputs["design"] + "/"
        files = {n[len(design):]: digest for n, digest in digests.items() if n.startswith(design)}
        data = json.dumps(files, sort_keys=True, separators=(",", ":")).encode()
        self.assertEqual(hashlib.sha256(data).hexdigest(), inputs["sha256"])
        for name, value in inputs["drivers"].items():
            stored = "rtl/board.sv" if name == "simulation/board.sv" else name
            if board == "nvdla":
                stored = "guest/" + name.removeprefix("simulation/")
            self.assertEqual(digests[stored], value)
        if board == "nvdla":
            self.assertEqual(set(info["guest"]), NVDLA_GUEST)
            self.assertEqual(set(inputs["drivers"]), {"simulation/" + name for name in info["guest"]})
            self.assertEqual(hashlib.sha256((base / "layer.hpp.txt").read_bytes()).hexdigest(), digests["guest/layer.hpp"])
            self.assertEqual(hashlib.sha256((base / "mnist.hpp.txt").read_bytes()).hexdigest(), digests["guest/mnist.hpp"])
            self.assertIn("example/utilities/mnist.py", digests)
        for name, value in info["packaging"].items():
            self.assertEqual(hashlib.sha256((HERE / name).read_bytes()).hexdigest(), value)
        for name in ("adapter.cpp", "board.hpp", "rebuild.py", "compat.cpp", "BUILD.txt", "NOTICE"):
            self.assertIn(name, digests)
        for key in ("guest", "rtl"):
            for name, digest in info[key].items():
                self.assertEqual(digests[key + "/" + name], digest)
        self.assertIn("COPYING" if board.startswith("sparc") else "LICENSE", digests)
        self.assertEqual(digests["LICENSE.runtime"], info["notices"]["LICENSE.runtime"])
        self.assertTrue(any(name.endswith(".rb") and name.startswith("example/") for name in digests))


if __name__ == "__main__":
    unittest.main()
