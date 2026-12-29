# frozen_string_literal: true

require 'circt/dsl'

class FullAdder < CIRCT::Component
  input :a
  input :b
  input :cin
  output :sum
  output :cout
  output :propagate_bit
  output :generate_bit
  output :carry_in_bit

  behavior do
    propagate_bit <= a ^ b
    generate_bit <= a & b
    carry_in_bit <= cin & propagate_bit
    sum <= propagate_bit ^ cin
    cout <= generate_bit | carry_in_bit
  end
end
