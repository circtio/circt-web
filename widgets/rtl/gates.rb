# frozen_string_literal: true

require 'circt/dsl'

class LogicGates < CIRCT::Component
  input :a
  input :b
  output :and_out
  output :or_out
  output :xor_out
  output :not_out
  output :nand_out
  output :nor_out

  behavior do
    and_out <= a & b
    or_out <= a | b
    xor_out <= a ^ b
    not_out <= ~a
    nand_out <= ~(a & b)
    nor_out <= ~(a | b)
  end
end
