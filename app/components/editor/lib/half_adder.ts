import { buildMirbSessionReplaySource } from '../../terminal/lib/mirb_source';

// This is the source distributed as /labs/agent/half_adder.rb. A URL can
// select this built-in regression but cannot supply source or a test body.
export const HALF_ADDER_SOURCE = `require 'circt/dsl'

class HalfAdder < CIRCT::Component
  input :a
  input :b
  output :sum
  output :carry

  behavior do
    sum   <= a | b
    carry <= a & b
  end
end
`;

const VECTORS = `adder = HalfAdder.new('bit')
[[0, 0], [0, 1], [1, 0], [1, 1]].map do |a, b|
  adder.set_input(:a, a)
  adder.set_input(:b, b)
  adder.propagate
  [a, b, adder.get_output(:sum), adder.get_output(:carry)]
end`;

export const DEFAULT_EDITOR_SOURCE = HALF_ADDER_SOURCE.replace('a | b', 'a ^ b') + '\n' + VECTORS;

export function requestsHalfAdder(search: string) {
  return new URLSearchParams(search).get('example') === 'half-adder';
}

export function halfAdderProgram(source: string) {
  // SyntaxError inherits from ScriptError. The usual StandardError rescue
  // in a mirb session does not handle a partially edited class definition.
  return [
    'begin',
    buildMirbSessionReplaySource([source, VECTORS]),
    'rescue ScriptError => error',
    '  puts "__RHDL_SESSION_ERROR__:" + error.class.to_s + " " + error.message',
    'end'
  ].join('\n');
}

export function readHalfAdderRows(result: { exitCode: number; stdout: string; stderr: string }): number[][] {
  // Ruby's inspect format for integer arrays is JSON. Only accept the
  // last session result, so debug prints cannot replace measured rows.
  const outcome = [...result.stdout.matchAll(/__RHDL_SESSION_(RESULT|ERROR)__:(.*)/g)].at(-1);
  if (result.exitCode || !outcome) {
    throw new Error(result.stderr || 'Ruby exited without returning the four input pairs.');
  }
  if (outcome[1] === 'ERROR') {
    throw new Error(outcome[2].replace('file (rhdl-session)', 'in half_adder.rb'));
  }
  let rows: unknown;
  try {
    rows = JSON.parse(outcome[2]);
  } catch {
    throw new Error('Check that the component drives both sum and carry with integer outputs.');
  }
  if (!Array.isArray(rows) || rows.length !== 4 || !rows.every((row, i) =>
    Array.isArray(row) && row.length === 4 && row.every(Number.isSafeInteger) &&
    row[0] === (i >> 1) && row[1] === (i & 1)
  )) throw new Error('Expected four input pairs with integer outputs for sum and carry.');
  return rows;
}
