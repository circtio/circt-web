"""W1 alias resolution and the standalone source archive need no RTL checkout."""
import copy
import hashlib
import json
import os
from pathlib import Path
import subprocess
import sys
import tarfile
import tempfile
import unittest

sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from package import VERILATOR_VERSION, package, resolve_aliases, verify_hierarchy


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

    def test_cross_checks_elaborated_interfaces_and_direct_drivers(self):
        left = dict(name='sparc_0', module_name='sparc', connections=[pin('clk', 'in', 'clock')],
                    ports=[dict(name='clk', width=1, direction='in')])
        right = dict(name='sparc_1', module_name='sparc', connections=[pin('clk', 'in', 'clock')],
                     ports=[dict(name='clk', width=1, direction='in')])
        model = dict(name='s1_top', module_name='s1_top', instances=[left, right],
                     ports=[dict(name='clock', width=1, direction='in')])
        rtl = copy.deepcopy(model)
        rtl['instances'].reverse()
        verify_hierarchy(model, rtl)
        rtl['instances'][0]['ports'][0]['width'] = 2
        with self.assertRaisesRegex(ValueError, 'sparc_1'):
            verify_hierarchy(model, rtl)
        rtl = copy.deepcopy(model)
        rtl['instances'][0]['connections'][0]['signal']['name'] = 'wrong'
        with self.assertRaisesRegex(ValueError, 'sparc_0'):
            verify_hierarchy(model, rtl)
        rtl['instances'].pop()
        with self.assertRaisesRegex(ValueError, 's1_top'):
            verify_hierarchy(model, rtl)

    def test_rejects_stale_staged_source_before_packaging(self):
        with tempfile.TemporaryDirectory() as tmp:
            build = Path(tmp)
            (build / 'source').mkdir()
            (build / 'source/verilator.version').write_text('0.000\n')
            with self.assertRaisesRegex(ValueError, 'verilator.version'):
                package(build, build)

    def test_rejects_direct_rtl_and_stale_explorer_before_packaging(self):
        with tempfile.TemporaryDirectory() as tmp:
            build = Path(tmp)
            source = build / 'source'
            (source / 'rtl').mkdir(parents=True)
            (source / 'verilator.version').write_text(VERILATOR_VERSION)
            record = dict(top='s1_top', frontend='verilog', lowering='rtl')
            (source / 'provenance.json').write_text(json.dumps(record))
            with self.assertRaisesRegex(ValueError, 'Ruby'):
                package(build, build)

            empty = hashlib.sha256(b'').hexdigest()
            (source / 'rtl/s1_top.sv').touch()
            (build / 'ports.json').touch()
            (build / 'hierarchy.json').write_text('changed')
            record.update(frontend='ruby', lowering='firrtl', verilog=empty,
                          abi=dict(ports=empty, generated={}), hierarchy=empty)
            (source / 'provenance.json').write_text(json.dumps(record))
            with self.assertRaisesRegex(ValueError, 'hierarchy'):
                package(build, build)

            (build / 'hierarchy.json').write_bytes(b'')
            (build / 'firmware.json').write_text(json.dumps(dict(name='dual_core_sum_squares')))
            with self.assertRaisesRegex(ValueError, 'dual_core_triangle'):
                package(build, build)

    def test_archive_carries_rebuild_pin(self):
        web = Path(__file__).resolve().parents[3]
        with tarfile.open(web / 'assets/sparc64/source.tar.gz') as archive:
            pin = (web / 'tools/verilator.version').read_bytes()
            self.assertEqual(archive.extractfile('sparc64/verilator.version').read(), pin)
            self.assertEqual(archive.extractfile('sparc64/tools/verilator.version').read(), pin)
            record = json.load(archive.extractfile('sparc64/provenance.json'))
            self.assertEqual(record['abi']['generated']['verilator.version'], hashlib.sha256(pin).hexdigest())
            graph = (web / 'assets/sparc64/hierarchy.json').read_bytes()
            self.assertEqual(record['hierarchy'], hashlib.sha256(graph).hexdigest())
            self.assertIn(b'Verilator ' + pin.strip(), archive.extractfile('sparc64/BUILD.txt').read())
            files = archive.extractfile('sparc64/files.f').read().decode().splitlines()
            self.assertEqual([arg for arg in files if not arg.startswith('-')], ['rtl/s1_top.sv'])
            self.assertNotIn('--public-flat-rw', files)
            probes = archive.extractfile('sparc64/pins.vlt').read()
            self.assertIn(b'public_flat_rd -module "sparc_ifu_thrcmpl" -var "completion"', probes)
            self.assertNotIn(b'public_flat_rw', probes)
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
