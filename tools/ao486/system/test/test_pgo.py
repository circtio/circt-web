"""Test the native PGO build without a toolchain, firmware, or RTL checkout."""
import contextlib
import io
import os
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch

sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import build
from verilator_hierarchy import VERILATOR_VERSION


class PgoBuildTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory(prefix="ao486 build ")
        self.addCleanup(tmp.cleanup)
        # build.py resolves the output and training directories, including symlinks in TMPDIR.
        self.root = Path(tmp.name).resolve()
        self.out = self.root / "build"
        self.obj = self.out / "obj"
        self.media = self.root / "my media"
        self.reference = self.root / "reference"
        for rel in ("rom/boot0.rom", "rom/boot1.rom", "bin/msdos622_boot.img"):
            file = self.media / rel
            file.parent.mkdir(parents=True, exist_ok=True)
            file.write_bytes(b"fixture")
        (self.reference / "rtl").mkdir(parents=True)
        (self.reference / "rtl/system.v").touch()
        self.obj.mkdir(parents=True)
        (self.obj / "Vsystem_classes.mk").write_text("  Vsystem \n")
        (self.obj / "Vsystem.cpp").touch()
        (self.root / "include").mkdir()
        self.config = self.root / "include/verilated_config.h"
        self.config.write_text(f'#define VERILATOR_VERSION "{VERILATOR_VERSION} 2026-04-26"')
        for name in ("verilated", "verilated_dpi", "verilated_threads"):
            (self.root / f"include/{name}.cpp").touch()
        self.commands = []

    def invoke(self, *args, compiler_version="clang version 19.1", merger_version="LLVM version 19.1",
               env=None, verilator_version=VERILATOR_VERSION):
        def query(cmd, **kwargs):
            if cmd == [build.VL, "--version"]:
                return f"Verilator {verilator_version} 2026-04-26 rev v{verilator_version}"
            if "--getenv" in cmd:
                return str(self.root)
            return merger_version if "profdata" in cmd[0] else compiler_version

        def run(cwd, *cmd, env=None, log=None):
            self.commands.append(cmd)
            if "merge" in cmd:
                self.assertEqual(Path(cmd[-1]).read_bytes(), b"counters")
                Path(cmd[cmd.index("-o") + 1]).write_bytes(b"profile")
            elif "-o" in cmd:
                Path(cmd[cmd.index("-o") + 1]).write_bytes(b"binary")
            elif "--cycles" in cmd:
                self.assertEqual(Path(cmd[cmd.index("--software") + 1]), self.media)
                (cwd / env["LLVM_PROFILE_FILE"]).write_bytes(b"counters")

        argv = ["build.py", "--reference", str(self.reference), "--build-dir", str(self.out), *args]
        with patch.object(sys, "argv", argv), patch.object(build, "run", run), \
                patch.object(build, "reference_inputs", return_value={}), \
                patch.object(build.subprocess, "check_output", query), \
                patch.object(build.shutil, "which", side_effect=lambda tool: tool), \
                patch.dict(os.environ, env or {}, clear=True), \
                contextlib.redirect_stdout(io.StringIO()):
            build.main()

    def test_wrong_verilator_rejected_before_elaboration(self):
        for target in ("--native", "--wasm", "--check", "--test"):
            with self.subTest(target=target), contextlib.redirect_stderr(io.StringIO()) as err:
                with self.assertRaises(SystemExit):
                    self.invoke(target, verilator_version="5.032")
                self.assertIn(f"Verilator {VERILATOR_VERSION}", err.getvalue())
                self.assertIn("5.032", err.getvalue())
                self.assertFalse(self.commands)

    def test_mismatched_headers(self):
        self.config.write_text('#define VERILATOR_VERSION "5.032 2025-01-01"')
        with contextlib.redirect_stderr(io.StringIO()) as err:
            with self.assertRaises(SystemExit):
                self.invoke("--native")
            self.assertIn("VERILATOR_ROOT", err.getvalue())
            self.assertFalse(self.commands)

    def test_profile_reuse_and_invalidation(self):
        options = ("--pgo", "--software", str(self.media))
        self.invoke("--native")
        plain = self.out / "native" / "Vsystem.cpp.sha256"
        original = plain.read_bytes()
        self.invoke(*options)
        self.assertTrue((self.out / "native-pgo/ao486-system").is_file())
        self.assertTrue(any("-fprofile-generate" in cmd for cmd in self.commands))
        self.assertTrue(any(str(arg).startswith("-fprofile-use=") for cmd in self.commands for arg in cmd))
        self.assertEqual(plain.read_bytes(), original)
        self.commands.clear()
        self.invoke(*options)
        self.assertFalse(any("--cycles" in cmd or "-c" in cmd for cmd in self.commands))
        (self.media / "rom/boot0.rom").write_bytes(b"changed")
        self.invoke(*options)
        (self.obj / "Vsystem.cpp").write_bytes(b"changed")
        self.invoke(*options)
        self.invoke(*options, compiler_version="clang version 19.2")
        self.assertEqual(sum("--cycles" in cmd for cmd in self.commands), 3)

    def test_default_toolchain_and_override(self):
        options = ("--pgo", "--software", str(self.media))
        self.invoke(*options)
        self.assertTrue(any(Path(cmd[0]).name == "clang++" and "-c" in cmd for cmd in self.commands))
        self.assertTrue(any(Path(cmd[0]).name == "llvm-profdata-19" and "merge" in cmd for cmd in self.commands))
        self.commands.clear()
        self.invoke(*options, env={"CXX": "/my compiler/clang++", "LLVM_PROFDATA": "/my compiler/llvm-profdata"})
        self.assertTrue(any(cmd[0] == "/my compiler/clang++" and "-c" in cmd for cmd in self.commands))
        self.assertTrue(any(cmd[0] == "/my compiler/llvm-profdata" and "merge" in cmd for cmd in self.commands))

    def test_mismatched_merger(self):
        with contextlib.redirect_stderr(io.StringIO()) as err:
            with self.assertRaises(SystemExit):
                self.invoke("--pgo", "--software", str(self.media), merger_version="Debian LLVM version 23.0")
            self.assertIn("LLVM_PROFDATA", err.getvalue())
            self.assertIn("19", err.getvalue())
            self.assertIn("23", err.getvalue())
        self.assertFalse(any("-c" in cmd for cmd in self.commands))

    def test_standalone_run_forwards_media_and_native_arguments(self):
        with patch.object(os, "execv") as execute, contextlib.redirect_stderr(io.StringIO()):
            self.invoke("--pgo", "--run", "--software", str(self.media), "--cycles", "10000")
        native = self.out / "native-pgo/ao486-system"
        execute.assert_called_once_with(native, [str(native), "--software", str(self.media), "--cycles", "10000"])

    def test_native_only_and_missing_tools(self):
        for args, message in [(("--pgo", "--wasm"), "native"),
                              (("--pgo", "--check"), "native"),
                              (("--pgo", "--software", str(self.media)), "Clang")]:
            with self.subTest(args=args), contextlib.redirect_stderr(io.StringIO()) as err:
                with self.assertRaises(SystemExit):
                    self.invoke(*args, compiler_version="g++ 14.2")
                self.assertIn(message, err.getvalue())


if __name__ == "__main__":
    unittest.main()
