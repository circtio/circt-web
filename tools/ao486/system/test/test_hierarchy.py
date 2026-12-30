"""Structure and aliases from a small --json-only tree, independent of the toolchain."""
import json
from pathlib import Path
import sys
import tempfile
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[3]))
from verilator_hierarchy import hierarchy


def var(name, direction="NONE", dtype="word"):
    return dict(type="VAR", name=name, addr=name, dtypep=dtype, direction=direction,
                varType="WIRE" if direction == "NONE" else "PORT")


def ref(name, dtype="word", access="RD"):
    return dict(type="VARREF", varp=name, name=name, dtypep=dtype, access=access)


def assign(wire, source):
    return dict(type="ALWAYS", keyword="cont_assign", stmtsp=[
        dict(type="ASSIGNW", lhsp=[ref(wire, access="WR")], rhsp=[source])])


class HierarchyTest(unittest.TestCase):
    def graph(self, *statements, sibling=False, **options):
        types = [dict(type="BASICDTYPE", addr="bit"),
                 dict(type="BASICDTYPE", addr="byte", range="7:0"),
                 dict(type="STRUCTDTYPE", addr="record", membersp=[dict(dtypep="bit"), dict(dtypep="byte")]),
                 dict(type="UNPACKARRAYDTYPE", addr="word", declRange="[2:5]", refDTypep="record")]
        leaf = dict(type="MODULE", name="leaf__W36", origName="leaf", addr="L",
                    stmtsp=[var("din", "INPUT"), var("dout", "OUTPUT")])
        instance = dict(type="CELL", name="ram", modp="L", pinsp=[
            dict(name="din", modVarp="din", exprp=[ref("bus")]),
            dict(name="dout", modVarp="dout", exprp=[ref("result", access="WR")]),
            dict(name="slice", modVarp="slice", exprp=[dict(type="SEL", fromp=[ref("word")])])])
        top = dict(type="MODULE", name="top", origName="top", addr="T", stmtsp=[
            var("port", "INPUT"), var("bus"), var("alias"), var("result", "OUTPUT"),
            *statements, dict(type="GENBLOCK", name="cache[3]", itemsp=[instance])])
        if sibling:
            top["stmtsp"].append(dict(type="CELL", name="source", modp="L", pinsp=[
                dict(name="dout", modVarp="dout", exprp=[ref("alias", access="WR")])]))
        data = dict(modulesp=[top, leaf], miscsp=[dict(type="TYPETABLE", typesp=types)])
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "tree.json"
            path.write_text(json.dumps(data))
            return hierarchy(path, "top", **options)

    def test_interfaces_and_direct_connections(self):
        node = self.graph(assign("alias", ref("port")), assign("bus", ref("alias")))
        child, = node["instances"]
        self.assertEqual((child["name"], child["module_name"]), ("cache[3].ram", "leaf"))
        self.assertEqual(child["ports"], [
            dict(name="din", width=36, direction="in"), dict(name="dout", width=36, direction="out")])
        self.assertEqual(child["connections"], [
            dict(port_name="din", direction="in", signal=dict(kind="signal", width=36, name="port")),
            dict(port_name="dout", direction="out", signal=dict(kind="signal", width=36, name="result"))])
        self.assertNotIn("instances", self.graph(max_depth=0))

    def test_keep_local_names_unless_a_component_drives_the_wire(self):
        wire = assign("bus", ref("alias"))
        for sibling, expected in [(False, "bus"), (True, "alias")]:
            node = self.graph(wire, sibling=sibling)
            pins = node["instances"][0]["connections"]
            self.assertEqual(pins[0]["signal"]["name"], expected)

    def test_only_unambiguous_equal_width_wires_are_aliases(self):
        cases = [
            [assign("bus", ref("port", dtype="byte"))],
            [assign("bus", dict(type="SEL", fromp=[ref("port")]))],
            [assign("bus", ref("port")), assign("bus", ref("alias"))],
            [assign("bus", ref("alias")), assign("alias", ref("bus"))],
        ]
        for case in cases:
            with self.subTest(case=case):
                pins = self.graph(*case)["instances"][0]["connections"]
                self.assertEqual(pins[0]["signal"]["name"], "bus")
