# frozen_string_literal: true

require 'fileutils'
require_relative '../raised_board'

# The CPU-only and system.v boards have different ABI adapters. Both must
# compile exactly this design before Verilator sees either board.
module RaisedCpu
  def self.elaborate(root)
    digest = RaisedBoard.source_digest(root)
    package = RHDL::Examples::AO486::RuntimeDesign.load(root: root)
    record = RaisedBoard.record(root: root, top: 'ao486', design: package.design, verilog_path: package.verilog_path)
    raise 'AO486 Ruby changed during elaboration. Rebuild the board.' unless record.fetch('ruby') == digest

    [package, record]
  end
end

if $PROGRAM_NAME == __FILE__
  workspace, output, override = ARGV
  $LOAD_PATH.unshift(File.join(workspace, 'lib'))
  require 'rhdl/codegen'
  require File.join(workspace, 'examples/ao486/utilities/runners/runtime_design')
  package, record = RaisedCpu.elaborate(override || RHDL::Examples::AO486::RuntimeDesign::ROOT)
  FileUtils.cp(package.verilog_path, File.join(output, 'ao486.sv'))
  File.write(File.join(output, 'cpu.json'), JSON.pretty_generate(record) + "\n")
end
