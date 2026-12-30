import test from 'node:test';
import assert from 'node:assert/strict';
import { sourceAssignments } from '../../../../app/components/explorer/lib/schematic_assignments';
import type { HierarchySource } from '../../../../app/components/explorer/lib/hierarchy_source';

const file = (text: string): HierarchySource => ({
  name: 'shift', language: 'Verilog', line: 2, path: 'shift.v',
  text: 'module other; wire x; assign x = 1; endmodule\n' + text +
    '\nmodule later; wire y; assign y = 0; endmodule'
});

test('an HDL-backed structural module can show continuous dependencies at their declared widths', () => {
  const source = file(`module shift(input [31:0] x, input use_x, output [31:0] result);
    wire [31:0] mask;
    assign mask = {32{use_x}};
    // assign result = 1;
    assign result = use_x ? (x[31:0] & mask) :
                             {x[15:0], 16'd0};
    /* assign mask = \`MASK; */
    endmodule`);
  const { assignments, widths } = sourceAssignments(source);
  assert.deepEqual(assignments, [
    { target: 'mask', inputs: ['use_x'], mux: false },
    { target: 'result', inputs: ['use_x', 'x', 'mask'], mux: true }
  ]);
  assert.equal(widths.get('result'), 32);
  assert.equal(widths.get('mask'), 32);
  assert.equal(widths.get('use_x'), 1);
  assert.equal(widths.has('y'), false);
});

test('skip ambiguous, generated, conditional, procedural and partial assignments', () => {
  const source = file(`module shift(input x, output [3:0] y, output z);
    wire a, b, c;
    wire d;
    \`ifdef LEGACY
      assign z = x;
    \`else
      assign z = 1;
    \`endif
    assign y[1] = x;
    assign d = x;
    assign d = ~x;
    always @* begin y = 4'd5; end
    generate if (P) begin assign z = x; end endgenerate
  endmodule`);
  assert.deepEqual(sourceAssignments(source).assignments, []);
  assert.deepEqual(sourceAssignments({ ...source, generated: true }).assignments, []);
  assert.deepEqual(sourceAssignments({ ...source, language: 'VHDL' }).assignments, []);
});

test('generated SystemVerilog net declarations are continuous assignments too', () => {
  const source = file(`module shift(input [31:0] x, input en, output [31:0] result);
    wire [31:0] _GEN = en ? x : 32'h0;
    assign result = _GEN;
  endmodule`);
  const parsed = sourceAssignments({ ...source, language: 'SystemVerilog', generated: true });
  assert.deepEqual(parsed.assignments, [
    { target: '_GEN', inputs: ['en', 'x'], mux: true },
    { target: 'result', inputs: ['_GEN'], mux: false }
  ]);
});
