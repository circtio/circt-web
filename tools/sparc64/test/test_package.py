"""W1 alias resolution and the standalone source archive need no RTL checkout."""
import os
from pathlib import Path
import subprocess
import sys
import tarfile
import tempfile
import unittest

sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from package import package, resolve_aliases


def pin(name, direction, net, width=1):
    return dict(port_name=name, direction=direction,
                signal=dict(kind='signal', name=net, width=width))


class SparcHierarchyTest(unittest.TestCase):
    def test_direct_drivers_and_conflicts(self):
        ports = [dict(name='clock', width=1, direction='in'),
                 dict(name='result', width=8, direction='out'),
                 dict(name='shared', width=1, direction='out')]
        left = dict(name='left', ports=[], connections=[
            pin('clk', 'in', 'clock'), pin('read', 'in', 'result', 8),
            pin('unbound', 'in', 'unused'), pin('one', 'out', 'shared')])
        right = dict(name='right', ports=[], connections=[
            pin('write', 'out', 'result', 8), pin('two', 'out', 'shared'),
            pin('ambiguous', 'in', 'shared'), pin('narrow', 'in', 'result')])
        root = dict(name='root', ports=ports, instances=[left, right])
        resolve_aliases(root)
        self.assertEqual(root['assigns'], [dict(target='result', expr=dict(
            kind='signal', name='right.write', width=8))])
        self.assertEqual([p['signal'] for p in left['connections']], [
            dict(kind='signal', name='clock', width=1),
            dict(kind='signal', name='right.write', width=8), 'left.one'])
        self.assertEqual([p['signal'] for p in right['connections']], ['right.write', 'right.two'])

    def test_rejects_stale_staged_source_before_packaging(self):
        with tempfile.TemporaryDirectory() as tmp:
            build = Path(tmp)
            (build / 'source').mkdir()
            (build / 'source/verilator.version').write_text('0.000\n')
            with self.assertRaisesRegex(ValueError, 'verilator.version'):
                package(build, build)

    def test_archive_carries_rebuild_pin(self):
        web = Path(__file__).resolve().parents[3]
        with tarfile.open(web / 'assets/sparc64/source.tar.gz') as archive:
            pin = (web / 'tools/verilator.version').read_bytes()
            self.assertEqual(archive.extractfile('sparc64/verilator.version').read(), pin)
            self.assertEqual(archive.extractfile('sparc64/rebuild.sh').read(),
                             (web / 'tools/sparc64/rebuild.sh').read_bytes())

    def test_standalone_rebuild_rejects_wrong_executable_or_headers(self):
        web = Path(__file__).resolve().parents[3]
        with tempfile.TemporaryDirectory(prefix='w1 archive ') as tmp:
            root = Path(tmp)
            with tarfile.open(web / 'assets/sparc64/source.tar.gz') as archive:
                for name in ('rebuild.sh', 'verilator.version'):
                    (root / name).write_bytes(archive.extractfile('sparc64/' + name).read())
            expected = (root / 'verilator.version').read_text().strip()
            (root / 'include').mkdir()
            (root / 'include/verilated_config.h').write_text('#define VERILATOR_VERSION "0.000 old"\n')
            executable = root / 'verilator'
            executable.write_text('''#!/bin/sh
case "$1" in
    --version) echo "Verilator $CLI_VERSION fixture" ;;
    --getenv) pwd ;;
    *) exit 2 ;;
esac
''')
            executable.chmod(0o755)
            for version, reason in [('0.000', 'found Verilator'), (expected, 'headers')]:
                with self.subTest(version=version):
                    env = dict(os.environ, PATH=tmp + os.pathsep + os.environ['PATH'], CLI_VERSION=version)
                    run = subprocess.run(['bash', 'rebuild.sh', 'build'], cwd=root, env=env,
                                         capture_output=True, text=True)
                    self.assertNotEqual(run.returncode, 0)
                    self.assertIn(expected, run.stderr)
                    self.assertIn(reason, run.stderr)
