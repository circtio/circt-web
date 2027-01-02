"""Package a standalone W1 module and its corresponding buildable source."""

import gzip
import hashlib
import json
import re
from pathlib import Path
import shutil
import subprocess
import sys
import tarfile
import tempfile

sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from verilator_hierarchy import VERILATOR_VERSION, check_verilator, hierarchy as verilator_hierarchy

WEB = Path(__file__).resolve().parents[2]
ASSETS = WEB / 'assets/sparc64'


def sha(data):
    return hashlib.sha256(data).hexdigest()


def resolve_aliases(node):
    """Bind direct W1 wires to the one port driving them at this level."""
    children = node.pop('instances', None)
    if not children:
        return
    drivers = {p['name']: dict(kind='signal', name=p['name'], width=p['width'])
               for p in node['ports'] if p['direction'] == 'in'}
    for child in children:
        for pin in child['connections']:
            if pin['direction'] == 'out':
                ref = pin['signal']
                wire = child['name'] + '.' + pin['port_name']
                pin['signal'] = wire
                net = ref['name']
                drivers[net] = None if net in drivers else dict(kind='signal', name=wire, width=ref['width'])

    # Leave multiply driven nets and width-changing expressions structural.
    def driver(ref):
        source = drivers.get(ref['name'])
        return source if source and source['width'] == ref['width'] else None

    node['assigns'] = [
        dict(target=p['name'], expr=source) for p in node['ports']
        if p['direction'] == 'out' and (source := driver(p))
    ]
    node['instances'] = children
    for child in children:
        pins = child.pop('connections')
        resolve_aliases(child)
        for pin in pins:
            if pin['direction'] == 'in':
                pin['signal'] = driver(pin['signal'])
        child['connections'] = [p for p in pins if p['signal']]


def normalize_lowering(node):
    """Restore the original W1 ALU instance name before binding its wires."""
    for child in node.get('instances', []):
        # 'logic' is legal in the imported hierarchy but a keyword in SV.
        # Normalize before resolving aliases so pin references follow suit.
        if (node['module_name'], child['module_name'], child['name']) == (
                'sparc_exu_alu', 'sparc_exu_alulogic', 'logic_0'):
            child['name'] = 'logic'
        normalize_lowering(child)


def memory_leaf(node):
    # FIRRTL memory operations are inside their owner in the design. Firtool
    # emits a separate SV leaf with one four-pin group per read/write port.
    match = re.fullmatch(r'(\w+)_([1-9]\d*)x([1-9]\d*)', node['module_name'])
    if not match or node.get('instances'):
        return False
    # Several named or numbered banks share a lowered definition, e.g.
    # regfile_low_ext and regfile_high_ext both instantiate regfile_128x39.
    if not re.fullmatch(rf'{match[1]}(?:\d+|_\w+)?_ext', node['name']):
        return False
    depth, bits = int(match[2]), int(match[3])
    ports = {p['name']: (p['direction'], p['width']) for p in node['ports']}
    if len(ports) != len(node['ports']):
        return False
    expected = {}
    for kind in 'RW':
        i = 0
        while f'{kind}{i}_addr' in ports:
            pin = f'{kind}{i}_'
            expected.update({pin + 'addr': ('in', (depth - 1).bit_length()),
                             pin + 'clk': ('in', 1), pin + 'en': ('in', 1),
                             pin + 'data': ('out' if kind == 'R' else 'in', bits)})
            i += 1
        if not i:
            return False
    return expected == ports


def verify_hierarchy(raised, rtl):
    """Cross-check the FIRRTL-derived explorer against the exact compiled SV."""
    def interface(node):
        ports = sorted((p['name'], p['direction'], p['width']) for p in node['ports'])
        return node['name'], node['module_name'], ports

    def children(node):
        instances = node.get('instances', [])
        by_name = {child['name']: child for child in instances}
        if len(by_name) != len(instances):
            raise ValueError(f"Duplicate W1 instance at {node['name']}")
        return by_name

    def links(node):
        return {p['port_name']: p['signal'] for p in node.get('connections', []) if p['direction'] == 'in'}

    def outputs(node):
        return {a['target']: a['expr'] for a in node.get('assigns', [])}

    name = raised['name']
    lhs, rhs = children(raised), children(rtl)
    if interface(raised) != interface(rtl) or lhs.keys() - rhs.keys():
        raise ValueError(f'W1 Ruby and Verilator interfaces differ at {name}')
    for extra in rhs.keys() - lhs.keys():
        if not memory_leaf(rhs[extra]):
            raise ValueError(f'Unexpected W1 Verilator instance at {name}.{extra}')
    # Either IR may retain extra internal wires. Reject contradictory
    # direct drivers without fabricating links for unresolved expressions.
    for extract in (links, outputs):
        a, b = extract(raised), extract(rtl)
        for pin in a.keys() & b.keys():
            if a[pin] != b[pin]:
                raise ValueError(f'W1 Ruby and Verilator drivers differ at {name}.{pin}')
    for key, child in lhs.items():
        verify_hierarchy(child, rhs[key])


def check_rtl(source, raised):
    check_verilator('verilator')
    with tempfile.TemporaryDirectory() as tmp:
        tree = Path(tmp) / 'w1.tree.json'
        subprocess.run(['verilator', '--json-only', '--json-only-output', tree, '--top-module', 's1_top',
                        '--Mdir', tmp, 'pins.vlt', '-f', 'files.f'], cwd=source, check=True)
        rtl = verilator_hierarchy(tree, 's1_top')
        normalize_lowering(rtl)
        resolve_aliases(rtl)
        verify_hierarchy(raised, rtl)


def source_archive(source):
    # Always include the exact compilation inputs alongside the binary.
    with (ASSETS / 'source.tar.gz').open('wb') as dst, \
            gzip.GzipFile(fileobj=dst, filename='', mode='wb', mtime=0) as out, \
            tarfile.open(fileobj=out, mode='w') as archive:
        entries = {p.relative_to(source).as_posix(): p for p in source.rglob('*') if p.is_file()}
        entries.update({'COPYING': ASSETS / 'COPYING', 'NOTICE': ASSETS / 'NOTICE'})
        for name, path in sorted(entries.items()):
            info = tarfile.TarInfo('sparc64/' + name)
            info.mode = 0o755 if name == 'rebuild.sh' else 0o644
            info.size = path.stat().st_size
            with path.open('rb') as content:
                archive.addfile(info, content)


def package(build, guest):
    source = build / 'source'
    pin = source / 'verilator.version'
    if not pin.is_file() or pin.read_text().strip() != VERILATOR_VERSION:
        raise ValueError(f'Stale or missing {pin}. Rebuild W1 with tools/sparc64/build.rb.')
    provenance = (source / 'provenance.json').read_bytes()
    record = json.loads(provenance)
    if ((record['top'], record['frontend'], record['lowering']) != ('s1_top', 'ruby', 'firrtl')
            or record.get('construction') != 'circt.construction.v2'):
        raise ValueError('W1 requires s1_top generated from editable typed Ruby through FIRRTL')
    if record['verilog'] != sha((source / 'rtl/s1_top.sv').read_bytes()):
        raise ValueError('SystemVerilog and Ruby build record do not match')
    for name, expected in record['abi']['generated'].items():
        if sha((source / name).read_bytes()) != expected:
            raise ValueError(f'SPARC64 ABI input changed after generation: {name}')
    if sha((build / 'ports.json').read_bytes()) != record['abi']['ports']:
        raise ValueError('SPARC64 pins changed after generation')
    hierarchy = (build / 'hierarchy.json').read_bytes()
    if sha(hierarchy) != record['hierarchy']:
        raise ValueError('SPARC64 hierarchy changed after generation')
    # The guest is a few hundred bytes of independently assembled code.
    config = json.loads((guest / 'firmware.json').read_text())
    if config['name'] != 'dual_core_triangle':
        raise ValueError('W1 requires the Rule 90 dual_core_triangle firmware')
    config['boot'] = list((guest / 'boot.bin').read_bytes())
    config['program'] = list((guest / 'program.bin').read_bytes())
    check_rtl(source, json.loads(hierarchy))
    (ASSETS / 'hierarchy.json').write_bytes(hierarchy)
    (ASSETS / 'provenance.json').write_bytes(provenance)
    source_archive(source)
    binary = 'sparc64_verilator.wasm'
    shutil.copyfile(build / binary, WEB / 'assets/pkg' / binary)
    pins = (build / 'ports.json').read_bytes().strip()
    (ASSETS / 'ports.json').write_bytes(pins + b'\n')
    (WEB / 'app/components/sparc64/model.ts').write_text(
        '// Generated by tools/sparc64/package.py from the W1 model and dual-core guest.\n'
        'export const sparcModel = {\n'
        f"  path: './assets/pkg/{binary}',\n"
        f"  sha256: '{sha((build / binary).read_bytes())}',\n"
        f"  pins: '{sha(pins)}',\n"
        f"  hierarchy: '{sha(hierarchy)}',\n"
        f"  provenance: '{sha(provenance)}',\n"
        f"  source: '{sha((ASSETS / 'source.tar.gz').read_bytes())}'\n"
        '};\n'
        'export const guest = ' + json.dumps(config, separators=(',', ':')) + ';\n')


if __name__ == '__main__':
    package(Path(sys.argv[1]).resolve(), Path(sys.argv[2]).resolve())
