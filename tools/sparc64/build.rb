# frozen_string_literal: true

# ruby tools/sparc64/build.rb /path/to/circt-workspace /path/to/output [--source-only]
require 'fileutils'
require 'json'
require_relative '../raised_hierarchy'
require_relative 'source_archive'

workspace = File.expand_path(($PROGRAM_NAME == __FILE__ && ARGV[0]) ||
                             ENV.fetch('CIRCT_WORKSPACE_ROOT', File.join(__dir__, '../../../..')))
$LOAD_PATH.unshift(File.join(workspace, 'lib'))
require File.join(workspace, 'examples/sparc64/utilities/runners/verilator_runner')
require File.join(workspace, 'lib/rhdl/cli/tasks/utilities/web_verilator_build')

module WebSparc64
  Runner = RHDL::Examples::SPARC64::VerilatorRunner
  Integration = RHDL::Examples::SPARC64::Integration
  extend RHDL::CLI::Tasks::WebVerilatorBuild

  # All browser signal slots are 32 bits. Split the full-width pins instead
  # of silently truncating the high PROM address or a big-endian bus word.
  def self.samples(runner)
    pins = {
      'wb_count' => [32, 'ctx->web.wb_count'], 'wb_faults' => [32, 'ctx->faults.size()'],
      'wb_cpu' => [1, 'ctx->web.wb_cpu'], 'wb_we' => [1, 'ctx->web.wb_we'],
      'wb_sel' => [8, 'ctx->web.wb_sel'], 'input_reads' => [8, 'ctx->web.input_reads'],
      'mailbox_writes' => [16, 'ctx->web.mailbox_writes'],
      'mailbox_status' => [32, 'read_wishbone_word(ctx, kMailboxStatus, 255, nullptr)'],
      'mailbox_result' => [32, 'read_wishbone_word(ctx, kMailboxValue, 255, nullptr)']
    }
    split = lambda do |name, expr, bits = 64|
      pins["#{name}_lo"] = [32, "static_cast<std::uint32_t>(#{expr})"]
      pins["#{name}_hi"] = [bits - 32, "(#{expr}) >> 32"]
    end
    %w[wbm_data_i wbm_addr_o wbm_data_o].each { |name| split.call(name, "ctx->dut->#{name}") }
    %w[wb_addr wb_data].each { |name| split.call(name, "ctx->web.#{name}") }
    2.times do |i|
      ifu = "sparc_#{i}__ifu"
      sample = ->(path) { runner.send(:debug_signal_expression, "#{ifu}__#{path}") }
      split.call("core#{i}_pc", sample.call('errdp__fdp_erb_pc_f'), 48)
      pins["core#{i}_completion"] = [4, sample.call('swl__completion')]
      # Fetch can lead by several instructions, including squashed paths.
      split.call("core#{i}_execute_pc", sample.call('fdp__pc_e'), 49)
      pins["core#{i}_execute_valid"] = [1, sample.call('fcl__ifu_exu_inst_vld_e')]
    end
    pins
  end

  def self.wrapper(bundle, dir)
    runner = Runner.new(source_bundle: bundle, source_kind: :rhdl_verilog, compile_now: false)
    reads = samples(runner)
    owner = runner.send(:debug_signal_expression, 'os2wb_inst__cpu').sub('root->', 'ctx->dut->rootp->')
    inputs = Integration::INPUT_SIGNAL_WIDTHS.select { |_, bits| bits <= 32 }
    outputs = Integration::OUTPUT_SIGNAL_WIDTHS.select { |_, bits| bits <= 32 }
    widths = inputs.merge(outputs).merge(reads.transform_values(&:first))
    ports = widths.map do |name, width|
      direction = inputs.key?(name) || name.start_with?('wbm_data_i_') ? 'in' : 'out'
      { name: name, direction: direction, width: width }
    end
    path = File.join(dir, 'std_abi_wrapper_s1_top')
    trace_inputs, trace_outputs = ports.partition { |pin| pin[:direction] == 'in' }
    runner.send(:write_std_abi_wrapper, path + '.cpp', path + '.h', inputs: inputs, outputs: outputs,
                debug_signals: reads.transform_values(&:first), trace_inputs: trace_inputs.map { |pin| pin[:name] },
                trace_outputs: trace_outputs.map { |pin| pin[:name] }) { |name| reads.fetch(name).last }
    cpp = File.read(path + '.cpp')
    # Keep the native low/high Wishbone timing and reset logic verbatim.
    # Fail if a new runner version changes either observation point.
    hooks = {
      'struct SimContext {' => 'WebSamples web;',
      'void clear_runtime_state(SimContext* ctx) {' => 'ctx->web = WebSamples{ctx->web.input_base};',
      'if (acked_response.valid) record_acknowledged_response(ctx, acked_response);' =>
        "if (acked_response.valid) ctx->web.acknowledge(acked_response, #{owner});"
    }
    hooks.each do |marker, line|
      raise "Missing native ABI hook: #{marker}" unless cpp.sub!(marker, "#{marker}\n  #{line}")
    end
    File.write(path + '.cpp', cpp)
    File.write(File.join(dir, 'layout.hpp'), <<~CPP)
      // From SPARC64::Integration, in guest physical bytes.
      constexpr std::uint64_t power_on_prom = #{Integration::POWER_ON_PROM_BASE}ULL;
      constexpr std::uint64_t boot_alias = #{Integration::BOOT_PROM_ALIAS_BASE}ULL;
      constexpr std::uint64_t program_base = #{Integration::PROGRAM_BASE}ULL;
      constexpr std::uint64_t mailbox_base = #{Integration::MAILBOX_STATUS}ULL;
      constexpr std::uint64_t mailbox_bytes = #{Integration::CONTROL_BLOCK_BYTES}ULL;
    CPP

    JSON.generate(name: bundle.top_module, ports: ports)
  end

  def self.source_tree(workspace, output, check: false)
    dir = File.join(output, 'source')
    raise "Use an empty output directory for the SPARC64 build" if File.exist?(dir)

    top = 's1_top'
    root = Integration::ImportLoader.source_import_dir(top: top)
    digest = RaisedBoard.source_digest(root)
    component = Integration::ImportLoader.load_component_class(top: 'S1Top', import_dir: root)
    design = component.to_circt_design(top_name: top, fresh: true)
    FileUtils.mkdir_p(File.join(dir, 'rtl'))
    verilog = File.join(dir, 'rtl', "#{top}.sv")
    RHDL::Codegen.write_verilog(design, path: verilog)
    record = RaisedBoard.record(root: root, top: top, design: design, verilog_path: verilog)
    raise 'SPARC64 Ruby changed during elaboration. Rebuild the board.' unless record.fetch('ruby') == digest

    hierarchy = RaisedHierarchy.generate(design)
    record['hierarchy'] = Digest::SHA256.hexdigest(hierarchy)
    FileUtils.cp(File.expand_path('../verilator.version', __dir__), dir)
    FileUtils.cp(%w[adapter.cpp rebuild.sh].map { |file| File.join(__dir__, file) }, dir)
    # Keep only the probes required for the dual-core display and source stops.
    flags = (Runner::VERILATOR_DEFAULT_FLAGS + Runner::VERILATOR_WARNING_FLAGS).uniq - ['--public-flat-rw']
    File.write(File.join(dir, 'files.f'), (flags + ["rtl/#{top}.sv"]).join("\n") + "\n")
    File.write(File.join(dir, 'pins.vlt'), <<~VLT)
      `verilator_config
      public_flat_rd -module "sparc_ifu_errdp" -var "fdp_erb_pc_f"
      public_flat_rd -module "sparc_ifu_thrcmpl" -var "completion"
      public_flat_rd -module "sparc_ifu_fdp" -var "pc_e"
      public_flat_rd -module "sparc_ifu_fcl" -var "ifu_exu_inst_vld_e"
      public_flat_rd -module "os2wb_dual" -var "cpu"
    VLT
    const_set(:COMPAT_SOURCE, File.join(dir, 'compat.cpp'))
    generate_compat_source
    bundle = Runner::GeneratedSourceBundle.new(top_module: top, top_file: verilog, fast_boot: true)
    ports = wrapper(bundle, dir) + "\n"
    files = %w[adapter.cpp compat.cpp files.f layout.hpp pins.vlt rebuild.sh verilator.version
               std_abi_wrapper_s1_top.cpp std_abi_wrapper_s1_top.h]
    record['abi'] = RaisedBoard.abi('sparc64', workspace: workspace, directory: dir, files: files, ports: ports)
    if check
      assets = File.expand_path('../../assets/sparc64', __dir__)
      return RaisedBoard.verify_fresh!(assets, record, hierarchy)
    end

    File.write(File.join(output, 'hierarchy.json'), hierarchy)
    File.write(File.join(output, 'ports.json'), ports)
    SourceArchive.write(workspace, dir, root, record)
  end
end

if $PROGRAM_NAME == __FILE__
  if ARGV.include?('--check')
    Dir.mktmpdir('check-sparc64') { |tmp| WebSparc64.source_tree(workspace, tmp, check: true) }
    exit
  end
  output = File.expand_path(ARGV.fetch(1))
  WebSparc64.source_tree(workspace, output)
  exec 'bash', File.join(output, 'source', 'rebuild.sh'), output unless ARGV.include?('--source-only')
end
