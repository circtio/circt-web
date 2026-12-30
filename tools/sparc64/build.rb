# frozen_string_literal: true

# ruby tools/sparc64/build.rb /path/to/circt-workspace /path/to/output [--source-only]
require 'fileutils'
require 'json'
require 'open3'

workspace = File.expand_path(ARGV.fetch(0))
output = File.expand_path(ARGV.fetch(1))
$LOAD_PATH.unshift(File.join(workspace, 'lib'))
require File.join(workspace, 'examples/sparc64/utilities/runners/verilator_runner')
require File.join(workspace, 'lib/rhdl/cli/tasks/utilities/web_verilator_build')

module WebSparc64
  Runner = RHDL::Examples::SPARC64::VerilatorRunner
  Integration = RHDL::Examples::SPARC64::Integration
  extend RHDL::CLI::Tasks::WebVerilatorBuild

  # All browser signal slots are 32 bits. Split the full-width pins instead
  # of silently truncating the high PROM address or a big-endian bus word.
  def self.samples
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
      ifu = "root->s1_top__DOT__sparc_#{i}__DOT__ifu__DOT__"
      split.call("core#{i}_pc", "#{ifu}errdp__DOT__fdp_erb_pc_f", 48)
      pins["core#{i}_completion"] = [4, "#{ifu}swl__DOT__completion"]
    end
    pins
  end

  def self.wrapper(bundle, dir)
    runner = Runner.new(source_bundle: bundle, source_kind: :staged_verilog, compile_now: false)
    reads = samples
    inputs = Integration::INPUT_SIGNAL_WIDTHS.select { |_, bits| bits <= 32 }
    outputs = Integration::OUTPUT_SIGNAL_WIDTHS.select { |_, bits| bits <= 32 }
    widths = inputs.merge(outputs).merge(reads.transform_values(&:first))
    ports = widths.map do |name, width|
      direction = inputs.key?(name) || name.start_with?('wbm_data_i_') ? 'in' : 'out'
      { name: name, direction: direction, width: width }
    end
    # The workspace generator uses class constants for its three signal
    # tables. This standalone build process exposes only the selected probes.
    Runner.const_set(:INPUT_SIGNAL_WIDTHS, inputs)
    Runner.const_set(:OUTPUT_SIGNAL_WIDTHS, outputs)
    Runner.send(:remove_const, :DEBUG_SIGNAL_WIDTHS)
    Runner.const_set(:DEBUG_SIGNAL_WIDTHS, reads.transform_values(&:first))
    runner.define_singleton_method(:debug_signal_expression) { |name| reads.fetch(name).last }

    path = File.join(dir, 'std_abi_wrapper_s1_top')
    runner.send(:write_std_abi_wrapper, path + '.cpp', path + '.h')
    cpp = File.read(path + '.cpp')
    # Pin trace discovery consults sim_blob's CSVs. Advertise read-only
    # aliases there as well without making the probes writable inputs.
    %w[in out].each do |direction|
      names = ports.select { |pin| pin[:direction] == direction }.map { |pin| pin[:name] }
      csv = "k_#{direction}put_names_csv[]"
      raise "Missing #{csv}" unless cpp.sub!(/#{Regexp.escape(csv)} = "[^"]*";/, %(#{csv} = "#{names.join(',')}";))
    end
    # Keep the native low/high Wishbone timing and reset logic verbatim.
    # Fail if a new runner version changes either observation point.
    hooks = {
      'struct SimContext {' => 'WebSamples web;',
      'void clear_runtime_state(SimContext* ctx) {' => 'ctx->web = WebSamples{ctx->web.input_base};',
      'if (acked_response.valid) record_acknowledged_response(ctx, acked_response);' =>
        'if (acked_response.valid) ctx->web.acknowledge(acked_response, ctx->dut->rootp->s1_top__DOT__os2wb_inst__DOT__cpu);'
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

  def self.revision(path)
    sha, status = Open3.capture2('git', '-C', path, 'rev-parse', 'HEAD')
    raise "Cannot determine source revision for #{path}" unless status.success?
    sha.strip
  end

  def self.source_tree(workspace, output)
    dir = File.join(output, 'source')
    bundle = Integration::StagedVerilogBundle.new(cache_root: File.join(output, 'stage'), fast_boot: true).build
    raise 'Expected W1 s1_top' unless bundle.top_module == 's1_top'
    FileUtils.mkdir_p(dir)
    FileUtils.cp_r(bundle.staged_root + '/.', File.join(dir, 'rtl'))
    FileUtils.cp(%w[adapter.cpp rebuild.sh build.rb].map { |file| File.join(__dir__, file) }, dir)
    # Also accept the standalone archive's adjacent pin when restaging.
    pin = File.join(__dir__, 'verilator.version')
    pin = File.expand_path('../verilator.version', __dir__) unless File.file?(pin)
    FileUtils.cp(pin, dir)
    FileUtils.cp(File.join(workspace, 'LICENSE'), File.join(dir, 'LICENSE.workspace'))
    flags = Runner::VERILATOR_DEFAULT_FLAGS + (Runner::VERILATOR_WARNING_FLAGS - ['--public-flat-rw'])
    args = (flags + bundle.verilator_args + [bundle.top_file]).uniq.map { |arg| arg.sub(bundle.staged_root, 'rtl') }
    File.write(File.join(dir, 'files.f'), args.join("\n") + "\n")
    File.write(File.join(dir, 'pins.vlt'), <<~VLT)
      `verilator_config
      public_flat_rd -module "sparc_ifu_errdp" -var "fdp_erb_pc_f"
      public_flat_rd -module "sparc_ifu_swl" -var "completion"
      public_flat_rd -module "os2wb_dual" -var "cpu"
    VLT
    const_set(:COMPAT_SOURCE, File.join(dir, 'compat.cpp'))
    generate_compat_source
    ports = wrapper(bundle, dir)
    File.write(File.join(output, 'ports.json'), ports + "\n")
    provenance(workspace, dir)
  end

  def self.provenance(workspace, dir)
    reference = Integration::StagedVerilogBundle::DEFAULT_REFERENCE_ROOT
    # The staged importer also normalizes Verilog and emits support stubs.
    # Supply the complete source delta, including these transformations.
    File.open(File.join(dir, 'stage.patch'), 'wb') do |patch|
      Dir.glob('**/*', base: File.join(dir, 'rtl')).sort.each do |name|
        staged = File.join(dir, 'rtl', name)
        next unless File.file?(staged)
        raw = File.join(reference, name)
        next if File.file?(raw) && FileUtils.compare_file(raw, staged)
        original = File.file?(raw) ? raw : File::NULL
        before = original == File::NULL ? File::NULL : "a/#{name}"
        diff, status = Open3.capture2('diff', '-u', '-L', before, '-L', "b/#{name}", original, staged)
        raise "Cannot compare #{name}" unless status.exitstatus == 1
        patch.write(diff)
      end
    end
    File.write(File.join(dir, 'BUILD.txt'), <<~TEXT)
      Rebuild the SPARC64 W1 model from this directory with
        bash rebuild.sh /path/to/output
      This requires Bash, GNU xargs, Verilator #{File.read(File.join(dir, 'verilator.version')).strip} and Emscripten 3.1.69.
      The included rtl directory contains the staged W1 fast-boot inputs.
      Original notices are preserved in each file. See stage.patch for the
      complete changes to the reference including the fast-boot patch,
      source normalization and generated hierarchy support.

      Source revisions
        https://github.com/freecores/sparc64soc  #{revision(reference)}
        https://github.com/circtio/circt-workspace  #{revision(workspace)}

      To regenerate this tree from the workspace with its pinned submodule
      initialized, use Ruby 3.3 and GNU diff
        ruby build.rb /path/to/circt-workspace /path/to/output --source-only
      This runs Integration::StagedVerilogBundle and the native Verilator
      runner generator. std_abi_wrapper_s1_top.cpp includes the complete
      wishbone_cycle.hpp implementation. The guest is loaded independently.
    TEXT
  end
end

WebSparc64.source_tree(workspace, output)
exec 'bash', File.join(output, 'source', 'rebuild.sh'), output unless ARGV.include?('--source-only')
