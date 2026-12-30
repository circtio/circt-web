# frozen_string_literal: true

# Regenerate the Verilator web board from the same editable CPU as the
# workspace's DOS runner. No firmware or operating system is linked into it.
require 'digest'
require 'fileutils'
require 'json'
require 'tmpdir'

WEB = File.expand_path('../..', __dir__)
ROOT = File.expand_path(($PROGRAM_NAME == __FILE__ && ARGV[0]) || ENV.fetch('CIRCT_WORKSPACE_ROOT', File.join(WEB, '../..')))
$LOAD_PATH.unshift(File.join(ROOT, 'lib'))
require 'rhdl/codegen'
require File.join(ROOT, 'examples/ao486/utilities/runners/runtime_design')
require File.join(ROOT, 'examples/ao486/utilities/runners/hdl_model')
require File.join(ROOT, 'lib/rhdl/cli/tasks/utilities/web_verilator_build')
require_relative '../raised_hierarchy'
require_relative 'raised_cpu'

module Web486
  extend RHDL::CLI::Tasks::WebVerilatorBuild
  include RHDL::Examples::AO486
  CPU = RHDL::Examples::AO486::HdlModel
  DIR = File.join(WEB, 'assets/ao486')
  PROJECT_ROOT = ROOT
  TOP_MODULE = 'ao486'
  VERILATOR_PREFIX = 'Vao486'
  # Fixed memory keeps the worker's 16 MiB guest RAM view valid across
  # batches, including while copying the floppy and allocating the model.
  INITIAL_MEMORY = 32 * 1024 * 1024
  CXX_FLAGS = %w[-include cstdint -std=c++17].freeze
  LINK_EXPORTS = %w[sim_wasm_alloc sim_wasm_dealloc sim_create sim_destroy sim_free_error
                    sim_get_caps sim_signal sim_exec sim_trace sim_blob runner_get_caps runner_probe
                    runner_run ao486_pc_mount ao486_program_pc ao486_key ao486_counter].freeze
  # The simulation worker uses 32-bit samples. Wider pins remain visible in
  # the structural hierarchy, without presenting a truncated sample as valid.
  PINS = CPU::PORTS.select { |_, bits| bits <= 32 }.freeze

  def self.wrapper
    # Do not embed the absolute checkout in the generated wrapper's SHA.
    header = File.join(File.dirname(CPU::HEADER), 'pc.hpp')
    CPU.verilator_source.sub(header.dump, '"pc.hpp"') + File.read(File.join(__dir__, 'adapter.cpp'))
  end

  def self.port_json
    ports = PINS.map do |name, width|
      { name: name, direction: CPU::INPUTS.key?(name) ? 'in' : 'out', width: width }
    end
    JSON.generate(name: TOP_MODULE, ports: ports)
  end

  def self.prepare(dir)
    # These two source paths are part of the workspace compiler's interface.
    const_set(:WRAPPER_SOURCE, File.join(dir, 'adapter.cpp'))
    const_set(:COMPAT_SOURCE, File.join(dir, 'compat.cpp'))
    File.write(WRAPPER_SOURCE, wrapper)
    RaisedBoard::PC_HEADERS.each do |name|
      FileUtils.cp(File.join(File.dirname(CPU::HEADER), name), dir)
    end
    generate_compat_source
    RaisedBoard.abi('ao486', workspace: ROOT, directory: dir,
                   files: %w[adapter.cpp compat.cpp], ports: port_json + "\n")
  end

  def self.compile(verilog, dir)
    # An independent circt-web checkout may differ from the workspace's web pin.
    RHDL::CLI::Tasks::WebVerilatorBuild.release(WEB) unless File.identical?(WEB, File.join(ROOT, 'web'))
    check_verilator!
    output = File.join(dir, 'ao486_verilator.wasm')
    FileUtils.cp(verilog, File.join(dir, 'ao486.sv'))
    run_tool!('verilator', '--cc', 'ao486.sv', '--top-module', TOP_MODULE, '--Mdir', dir,
              '--prefix', VERILATOR_PREFIX, '--x-assign', '0', '--x-initial', '0', '--noassert', '-O3',
              '-Wno-UNOPTFLAT', '-Wno-PINMISSING', '-Wno-WIDTHEXPAND', '-Wno-WIDTHTRUNC', chdir: dir)
    objects = compile_objects(dir, optimization: '-O3')
    run_tool!('em++', '-O2', '--no-entry', '-Wl,--export-memory', '-sASSERTIONS=0', '-sWASM_BIGINT',
              '-sSTACK_SIZE=1048576', "-sINITIAL_MEMORY=#{INITIAL_MEMORY}",
              *LINK_EXPORTS.map { |name| "-Wl,--export=#{name}" }, '-o', output, *objects)
    File.binread(output)
  end

  def self.save(wasm, hierarchy, provenance)
    json = port_json
    record = JSON.pretty_generate(provenance) + "\n"
    FileUtils.mkdir_p(DIR)
    File.binwrite(File.join(WEB, 'assets/pkg/ao486_verilator.wasm'), wasm)
    File.write(File.join(DIR, 'ports.json'), json + "\n")
    File.write(File.join(DIR, 'hierarchy.json'), hierarchy)
    File.write(File.join(DIR, 'provenance.json'), record)
    File.write(File.join(WEB, 'app/components/ao486/model.ts'), <<~TS)
      // Generated from the workspace's raised Ruby CPU by tools/ao486/build.rb.
      export const ao486Model = {
        path: './assets/pkg/ao486_verilator.wasm',
        sha256: '#{Digest::SHA256.hexdigest(wasm)}',
        pins: '#{Digest::SHA256.hexdigest(json)}',
        hierarchy: '#{Digest::SHA256.hexdigest(hierarchy)}',
        provenance: '#{Digest::SHA256.hexdigest(record)}'
      };
    TS
  end
end

if $PROGRAM_NAME == __FILE__
  root = RHDL::Examples::AO486::RuntimeDesign::ROOT
  package, record = RaisedCpu.elaborate(root)
  hierarchy = RaisedHierarchy.generate(package.design)
  Dir.mktmpdir('ao486-web') do |dir|
    record['abi'] = Web486.prepare(dir)
    if ARGV.include?('--check')
      RaisedBoard.verify_fresh!(Web486::DIR, record, hierarchy)
      next
    end
    wasm = Web486.compile(package.verilog_path, dir)
    RaisedBoard.verify!(record, root: root, top: Web486::TOP_MODULE)
    Web486.save(wasm, hierarchy, record)
  end
end
