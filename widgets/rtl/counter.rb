# frozen_string_literal: true

require 'circt/dsl'

class Counter4 < CIRCT::SequentialComponent
  include CIRCT::DSL::Sequential

  input :clk
  input :rst
  output :count, width: 4

  sequential clock: :clk, reset: :rst,
             reset_values: { count: 0 } do
    count <= count + 1
  end
end
