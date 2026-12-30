# frozen_string_literal: true

# Regenerate the Verilator web board from the same normalized CPU as the
# workspace's DOS runner. No firmware or operating system is linked into it.
require 'digest'
require 'fileutils'
require 'json'
require 'tmpdir'

WEB = File.expand_path('../..', __dir__)
ROOT = File.expand_path(ARGV.fetch(0) { ENV.fetch('CIRCT_WORKSPACE_ROOT', File.join(WEB, '../..')) })
$LOAD_PATH.unshift(File.join(ROOT, 'lib'))
require 'rhdl/codegen'
require File.join(ROOT, 'examples/ao486/utilities/runners/runtime_design')
require File.join(ROOT, 'examples/ao486/utilities/runners/hdl_model')
require File.join(ROOT, 'lib/rhdl/cli/tasks/utilities/web_verilator_build')
require_relative 'hierarchy'

module Web486
  extend RHDL::CLI::Tasks::WebVerilatorBuild
  include RHDL::Examples::AO486
  CPU = RHDL::Examples::AO486::HdlModel
  DIR = File.join(WEB, 'assets/ao486')
  PROJECT_ROOT = ROOT
  DEFAULT_VERILATOR_ROOT = '/usr/share/verilator'
  TOP_MODULE = 'ao486'
  VERILATOR_PREFIX = 'Vao486'
  # Fixed memory keeps the worker's 16 MiB guest RAM view valid across
  # batches, including while copying the floppy and allocating the model.
  INITIAL_MEMORY = 32 * 1024 * 1024
  CXX_FLAGS = %w[-include cstdint -std=c++17].freeze
  LINK_EXPORTS = %w[sim_wasm_alloc sim_wasm_dealloc sim_create sim_destroy sim_free_error
                    sim_get_caps sim_signal sim_exec sim_trace sim_blob runner_get_caps runner_probe
                    runner_run ao486_pc_mount ao486_key ao486_counter].freeze
  # The simulation worker uses 32-bit samples. Wider pins remain visible in
  # the structural hierarchy, without presenting a truncated sample as valid.
  PINS = CPU::PORTS.select { |_, bits| bits <= 32 }.freeze

  def self.wrapper
    reads = CPU::PORTS.keys.to_h { |name| [name, "return dut->#{name};"] }
    writes = CPU::INPUTS.to_h { |name, width| [name, "dut->#{name} = value & #{(1 << width) - 1}ULL;"] }
    CPU::HISTORY_SIGNALS.each do |name|
      path = VerilatorProbes.fields.fetch(name)
      reads[name] = "return dut->rootp->#{path};"
    end
    # The CPU routes decode EIP to a physical port.
    reads['pipeline_inst__decode_inst__eip'] = 'return dut->trace_arch_eip;'
    declarations = <<~CPP
      #include "Vao486.h"
      #include "Vao486___024root.h"
      #include "verilated.h"
      double sc_time_stamp() { return 0; }
    CPP
    model = <<~CPP
      Vao486 *dut = nullptr;
      ~Model() { delete dut; }
      void eval() { dut->eval(); }
      void reset() {
        delete dut;
        const char *args[] = {""};
        Verilated::commandArgs(1, args);
        dut = new Vao486();
        dut->clk = 0;
        dut->rst_n = 0;
        eval();
      }
    CPP
    CPU.source(reads, writes, declarations: declarations, model: model) + File.read(File.join(__dir__, 'adapter.cpp'))
  end

  def self.compile(verilog)
    Dir.mktmpdir('ao486-web') do |dir|
      # These two source paths are part of the workspace compiler's interface.
      const_set(:WRAPPER_SOURCE, File.join(dir, 'adapter.cpp'))
      const_set(:COMPAT_SOURCE, File.join(dir, 'compat.cpp'))
      output = File.join(dir, 'ao486_verilator.wasm')
      # Expose only the four internal probes required by the native runner
      # ABI. Publishing all internal nodes adds thousands of VPI entries.
      File.write(File.join(dir, 'pins.vlt'), <<~VLT)
        `verilator_config
        public_flat_rd -module "ao486" -var "_pipeline_inst_rd_eip"
        public_flat_rd -module "ao486" -var "_exception_inst_exc_eip"
        public_flat_rd -module "pipeline" -var "_execute_inst_exe_eip_final"
        public_flat_rd -module "ao486" -var "_exception_inst_exc_vector"
      VLT
      FileUtils.cp(verilog, File.join(dir, 'ao486.sv'))
      File.write(WRAPPER_SOURCE, wrapper)
      generate_compat_source
      run_tool!('verilator', '--cc', 'pins.vlt', 'ao486.sv', '--top-module', TOP_MODULE, '--Mdir', dir,
                '--prefix', VERILATOR_PREFIX, '--x-assign', '0', '--x-initial', '0', '--noassert', '-O3',
                '-Wno-UNOPTFLAT', '-Wno-PINMISSING', '-Wno-WIDTHEXPAND', '-Wno-WIDTHTRUNC', chdir: dir)
      objects = compile_objects(dir, optimization: '-O3')
      run_tool!('em++', '-O2', '--no-entry', '-Wl,--export-memory', '-sASSERTIONS=0', '-sWASM_BIGINT',
                '-sSTACK_SIZE=1048576', "-sINITIAL_MEMORY=#{INITIAL_MEMORY}",
                *LINK_EXPORTS.map { |name| "-Wl,--export=#{name}" }, '-o', output, *objects)
      File.binread(output)
    end
  end

  def self.save(wasm, hierarchy)
    ports = PINS.map do |name, width|
      { name: name, direction: CPU::INPUTS.key?(name) ? 'in' : 'out', width: width }
    end
    json = JSON.generate(name: TOP_MODULE, ports: ports)
    FileUtils.mkdir_p(DIR)
    File.binwrite(File.join(WEB, 'assets/pkg/ao486_verilator.wasm'), wasm)
    File.write(File.join(DIR, 'ports.json'), json + "\n")
    File.write(File.join(DIR, 'hierarchy.json'), hierarchy)
    File.write(File.join(WEB, 'app/components/ao486/model.ts'), <<~TS)
      // Generated by tools/ao486/build.rb from the workspace's normalized AO486 CPU.
      export const ao486Model = {
        path: './assets/pkg/ao486_verilator.wasm',
        sha256: '#{Digest::SHA256.hexdigest(wasm)}',
        pins: '#{Digest::SHA256.hexdigest(json)}'
      };
    TS
  end
end

if $PROGRAM_NAME == __FILE__
  imported = RHDL::Examples::AO486::RuntimeDesign.import
  Web486.save(Web486.compile(imported.normalized_verilog_path),
              Ao486Hierarchy.generate(imported.normalized_core_mlir_path))
end
