# frozen_string_literal: true

# A board can be packaged without the workspace. When the workspace is
# available, compare the exact editable inputs instead of trusting the WASM
# digest alone. No compilation or reference HDL checkout is required.
require 'digest'
require 'json'
require 'rbconfig'

module RaisedBoard
  module_function

  # These are inputs to the Verilator ABI in addition to the generated RTL.
  # Keep the paths relative to their checkouts. Neither model.ts nor the
  # packaged archive is an input to its own provenance.
  PC_HEADERS = %w[pc.hpp pc_disk.hpp pc_io.hpp pc_memory.hpp pc_video.hpp].freeze
  RUNNERS = {
    'ao486' => (%w[hdl_model.rb hdl_abi.hpp runtime_design.rb] + PC_HEADERS).map { |name| "examples/ao486/utilities/runners/#{name}" },
    'sparc64' => %w[examples/sparc64/utilities/runners/verilator_runner.rb
                    examples/sparc64/utilities/integration/constants.rb]
  }.freeze

  def hashes(root, files)
    files.to_h { |name| [name, Digest::SHA256.file(File.join(root, name)).hexdigest] }
  end

  def build_inputs(id, workspace:, tools: __dir__)
    scripts = %w[../verilator.version adapter.cpp build.rb]
    scripts << 'rebuild.sh' if id == 'sparc64'
    scripts << 'raised_cpu.rb' if id == 'ao486'
    sources = RUNNERS.fetch(id) + %w[lib/rhdl/cli/tasks/utilities/web_verilator_build.rb]
    { 'web' => hashes(File.join(tools, id), scripts), 'workspace' => hashes(workspace, sources) }
  end

  def abi(id, workspace:, directory:, files:, ports:)
    build_inputs(id, workspace: workspace).merge(
      'generated' => hashes(directory, files), 'ports' => Digest::SHA256.hexdigest(ports)
    )
  end

  def verify_build!(record, id:, workspace:, assets:, tools: __dir__)
    abi = record.fetch('abi')
    current = build_inputs(id, workspace: workspace, tools: tools)
    current['ports'] = Digest::SHA256.file(File.join(assets, 'ports.json')).hexdigest
    current.each do |name, value|
      raise "#{id} has stale #{name} ABI inputs. Rebuild the board." unless abi[name] == value
    end
    true
  end

  # A fresh CPU-only compile verifies both boards' CPU, including its
  # exact emitted SystemVerilog. The board shell has its own inputs.
  SYSTEM_INPUTS = %w[../verilator.version ../verilator_hierarchy.py raised_cpu.rb
                     system/build.py system/metadata.py system/source.py
                     system/rtl/prepare.py system/rtl/memories.sv system/board.hpp system/devices.hpp
                     system/activity.hpp system/compat.cpp system/wasm.cpp system/pins.def system/probes.vlt].freeze

  def verify_system!(assets, cpu:, workspace:, tools: __dir__)
    record = JSON.parse(File.read(File.join(assets, 'system_provenance.json')))
    abi = record.fetch('abi')
    unless record.fetch('top') == 'system' && record.fetch('cpu') == cpu.except('abi') &&
           abi.dig('generated', 'ao486.sv') == cpu.fetch('verilog')
      raise 'AO486 system CPU differs from the CPU-only Ruby build'
    end

    current = { 'web' => hashes(File.join(tools, 'ao486'), SYSTEM_INPUTS),
                'workspace' => hashes(workspace, %w[examples/ao486/utilities/runners/runtime_design.rb]),
                'ports' => Digest::SHA256.file(File.join(assets, 'system_ports.json')).hexdigest }
    current.each do |key, value|
      raise "AO486 full-system has stale #{key} inputs. Rebuild the board." unless abi[key] == value
    end
    true
  end

  def source_paths(root)
    files = Dir.glob('**/*.rb', base: root).sort
    raise "No raised Ruby in #{root}" if files.empty?

    files << 'import_report.json'
    files << 'source_manifest.json' if File.file?(File.join(root, 'source_manifest.json'))
    files
  end

  def source_digest(root)
    Digest::SHA256.hexdigest(JSON.generate(hashes(root, source_paths(root))))
  end

  def typed_ruby!(record, top)
    pipeline = record.slice('frontend', 'construction', 'lowering')
    unless pipeline.values_at('frontend', 'construction', 'lowering') == %w[ruby circt.construction.v2 firrtl]
      raise "#{top} must be compiled from typed Ruby through FIRRTL"
    end
    pipeline
  end

  def record(root:, top:, design:, verilog_path:)
    raise "Expected top #{top}" unless design.top_name == top
    pipeline = typed_ruby!(design.provenance, top)
    unless design.source_map.key?(top) && design.source_map.values.all? { |kind| kind == :generated }
      raise "#{top} must use generated hardware for every raised module"
    end
    report = JSON.parse(File.read(File.join(root, 'import_report.json')))
    expected = report.fetch('source_import', report).fetch('modules').keys
    unless report.fetch('top') == top && expected.sort == design.source_map.keys.sort &&
           expected.sort == design.hierarchy_names.sort
      raise "#{top} hierarchy does not match the import report"
    end

    {
      'top' => top, **pipeline, 'modules' => design.source_map.size,
      'ruby' => source_digest(root), 'firrtl' => Digest::SHA256.hexdigest(design.firrtl),
      'mlir' => Digest::SHA256.hexdigest(design.mlir), 'verilog' => Digest::SHA256.file(verilog_path).hexdigest
    }
  end

  def verify!(record, root:, top:)
    raise "Expected top #{top}" unless record.fetch('top') == top
    typed_ruby!(record, top)
    raise "#{top} has stale web assets. Rebuild from #{root}" unless record.fetch('ruby') == source_digest(root)

    true
  end

  def verify_fresh!(assets, record, hierarchy)
    expected = JSON.parse(File.read(File.join(assets, 'provenance.json')))
    changed = (expected.keys | record.keys).reject { |key| expected[key] == record[key] }
    if record.key?('abi') && record.dig('abi', 'ports') != Digest::SHA256.file(File.join(assets, 'ports.json')).hexdigest
      changed << 'ports'
    end
    changed << 'hierarchy' unless hierarchy == File.read(File.join(assets, 'hierarchy.json'))
    raise "#{record.fetch('top')} differs from a fresh build in #{changed.join(', ')}" unless changed.empty?

    true
  end
end

if $PROGRAM_NAME == __FILE__
  fresh = ARGV.delete('--fresh')
  workspace = File.expand_path(ARGV.shift || File.join(__dir__, '../../..'))
  targets = { 'ao486' => ['ao486', 'ao486/raised'], 'sparc64' => ['s1_top', 'sparc64/raised/s1_top'] }
  (ARGV.empty? ? targets.keys : ARGV).each do |id|
    top, relative = targets.fetch(id)
    record = JSON.parse(File.read(File.join(__dir__, '../assets', id, 'provenance.json')))
    RaisedBoard.verify!(record, root: File.join(workspace, 'examples', relative), top: top)
    RaisedBoard.verify_build!(record, id: id, workspace: workspace, assets: File.join(__dir__, '../assets', id))
    if id == 'ao486'
      RaisedBoard.verify_system!(File.join(__dir__, '../assets/ao486'), cpu: record, workspace: workspace)
    end
    if fresh
      # Match the build entry point, dependencies and clean-process loading
      # of the release script without invoking Verilator or Emscripten.
      script = File.join(__dir__, id, 'build.rb')
      system({ 'CIRCT_WORKSPACE_ROOT' => workspace }, RbConfig.ruby, script, workspace, '--check', exception: true)
    end
    proof = fresh ? 'a fresh Ruby compilation, ABI and hierarchy' : 'the WebAssembly source and ABI digests'
    puts "#{id}: #{record.fetch('modules')} modules from #{relative} match #{proof}"
  end
end
