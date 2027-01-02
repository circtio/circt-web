"""The PC chipset comes from Quartus, its CPU must come from Ruby."""
import hashlib
import io
import json
from pathlib import Path
import sys
import tarfile
import tempfile
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import build
import metadata
import source
from rtl import prepare


class TestRaisedCpu(unittest.TestCase):
    def setUp(self):
        # Exercise staging even on hosts without the pinned compiler. The
        # executable and header checks are covered by test_pgo.py.
        guard = patch.object(build, "check_verilator")
        guard.start()
        self.addCleanup(guard.stop)
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.reference = self.root / "reference"
        self.output = self.root / "build"
        self.originals = ["rtl/ao486/ao486.v", "rtl/cache/l1_icache.v",
                          "rtl/common/simple_mult.v", "rtl/common/simple_fifo_mlab.v"]
        files = [*self.originals, "rtl/cache/l2_cache.v", "rtl/system.v"]
        for name in files:
            path = self.reference / name
            path.parent.mkdir(exist_ok=True, parents=True)
            path.write_text("altsyncram #(1) ram();\naltdpram #(1) tag();\n")
        (self.reference / "files.qip").write_text("".join(
            f"set_global_assignment -name VERILOG_FILE {name}\n" for name in files))
        (self.reference / "rtl/system.v").write_text(
            "always @(posedge clk_sys) begin\n\treg in_reset = 1;\nend\nao486 ao486\n(\n\t.clk(clk_sys)\n);\n")
        self.cpu = b"module ao486; endmodule\n"
        self.record = {"top": "ao486", "frontend": "ruby", "construction": "circt.construction.v2", "lowering": "firrtl",
                       "verilog": hashlib.sha256(self.cpu).hexdigest()}

    def stage(self):
        def emit(workspace, output, ruby_dir):
            self.assertEqual(workspace, self.root)
            self.assertIsNone(ruby_dir)
            (output / "ao486.sv").write_bytes(self.cpu)
            (output / "cpu.json").write_text(json.dumps(self.record))

        with patch.object(prepare, "emit_cpu", emit), patch.object(prepare.shutil, "which", return_value="ghdl"), \
                patch.object(prepare, "synthesize_uart", side_effect=["uart0.v", "uart1.v"]):
            prepare.prepare(self.reference, self.output, workspace=self.root)

    def test_only_raised_cpu_and_its_l1_are_compiled(self):
        self.stage()
        files = (self.output / "files.f").read_text().splitlines()
        self.assertEqual(files.count("ao486.sv"), 1)
        self.assertFalse(set(self.originals).intersection(files))
        self.assertIn("rtl/cache/l2_cache.v", files)
        self.assertIn("board_altsyncram", (self.output / "rtl/cache/l2_cache.v").read_text())
        self.assertIn(".trace_wr_finished(cpu_trace_wr_finished)", (self.output / "rtl/system.v").read_text())
        self.assertEqual(metadata.cpu_record(self.output), self.record)
        (self.output / "ao486.sv").write_bytes(self.cpu + b"// changed\n")
        with self.assertRaisesRegex(ValueError, "CPU"):
            metadata.cpu_record(self.output)

    def test_old_cpu_builder_cannot_enter_published_builds(self):
        del self.record["construction"]
        self.stage()
        with self.assertRaisesRegex(ValueError, "CPU"):
            metadata.cpu_record(self.output)

    def test_original_cpu_cannot_enter_published_builds(self):
        self.stage()
        with (self.output / "files.f").open("a") as stream:
            stream.write("rtl/ao486/ao486.v\n")
        with self.assertRaisesRegex(ValueError, "CPU"):
            metadata.cpu_record(self.output)
        for options in ([], ["--wasm"], ["--check"], ["--native", "--wasm"]):
            argv = ["build.py", "--reference", str(self.reference), "--reference-cpu", *options]
            with patch.object(sys, "argv", argv), patch.object(build, "build_all") as run, \
                    patch("sys.stderr"), self.assertRaises(SystemExit) as exit_status:
                build.main()
            self.assertEqual(exit_status.exception.code, 2)
            run.assert_not_called()

    def test_all_builds_reject_an_edited_quartus_checkout_before_compiling(self):
        (self.reference / "LICENSE").touch()
        (self.reference / "rtl/ao486/startup_default.v").touch()
        for flags in (["--wasm"], ["--check"], ["--native"], ["--native", "--reference-cpu"]):
            argv = ["build.py", "--reference", str(self.reference), "--workspace", str(self.root),
                    "--build-dir", str(self.output), *flags]
            with self.subTest(flags=flags), patch.object(build, "run") as run, patch.object(sys, "argv", argv):
                with patch("sys.stderr", new_callable=io.StringIO) as stderr, self.assertRaises(SystemExit) as error:
                    build.main()
                self.assertEqual(error.exception.code, 1)
                self.assertIn("unmodified board sources", stderr.getvalue())
                run.assert_not_called()
        with self.assertRaisesRegex(ValueError, "unmodified board sources"):
            source.reference_inputs(self.reference)

    def test_cannot_stage_a_temporary_edit_to_a_verified_file(self):
        path = Path("rtl/system.v")
        expected = (self.reference / path).read_bytes()

        def prepare_only(cwd, *command, **kwargs):
            reference = Path(command[command.index("--reference") + 1])
            (self.reference / path).write_bytes(b"edited")
            self.assertEqual((reference / path).read_bytes(), expected)
            raise StopIteration  # No compilation needed to test the staging boundary.

        argv = ["build.py", "--reference", str(self.reference), "--workspace", str(self.root),
                "--build-dir", str(self.output), "--check"]
        with patch.object(build, "reference_inputs", return_value={path: expected}), \
                patch.object(build, "run", prepare_only), patch.object(sys, "argv", argv), \
                self.assertRaises(StopIteration):
            build.main()

    def test_archive_uses_exactly_the_ruby_bytes_that_were_checked(self):
        package = self.root / "examples/ao486/raised"
        package.mkdir(parents=True)
        files = {"ao486.rb": b"original", "import_report.json": b"{}"}
        for name, data in files.items():
            (package / name).write_bytes(data)
        loader = self.root / metadata.LOADER
        loader.parent.mkdir(parents=True)
        loader.touch()
        hashes = metadata.hashes(package, files)
        self.record["ruby"] = hashlib.sha256(json.dumps(hashes, separators=(",", ":")).encode()).hexdigest()
        self.stage()
        for name in ("probes.vlt", "uart0.v", "uart1.v"):
            (self.output / name).touch()
        web = metadata.provenance(self.output, self.root)["abi"]["web"]
        read = Path.read_bytes

        def edit_after_read(path):
            data = read(path)
            if path == package / "ao486.rb":
                path.write_bytes(b"edited")
            return data

        with patch.object(source, "reference_inputs", return_value={}):
            expected = source.source_archive(self.reference, self.root, self.output)
            with patch.object(Path, "read_bytes", edit_after_read):
                archive = source.source_archive(self.reference, self.root, self.output)
            self.assertEqual(archive, expected)
        with tarfile.open(fileobj=io.BytesIO(archive)) as packed:
            cpu = packed.extractfile("ao486-system/examples/ao486/raised/ao486.rb")
            self.assertEqual(cpu.read(), b"original")
            for name in ("verilator.version", "verilator_hierarchy.py"):
                tool = packed.extractfile("ao486-system/tools/" + name).read()
                self.assertEqual(hashlib.sha256(tool).hexdigest(), web["../" + name])
            instructions = packed.extractfile("ao486-system/BUILD.txt").read().decode()
            self.assertIn(f"Verilator {source.VERILATOR_VERSION}", instructions)
