# frozen_string_literal: true

# A board can be packaged without the workspace. When the workspace is
# available, compare the exact editable inputs instead of trusting the WASM
# digest alone. No compilation or reference HDL checkout is required.
require 'digest'
require 'json'
require 'rbconfig'

module RaisedBoard
  module_function

  def source_paths(root)
    files = Dir.glob('**/*.rb', base: root).sort
    raise "No raised Ruby in #{root}" if files.empty?

    files << 'import_report.json'
    files << 'source_manifest.json' if File.file?(File.join(root, 'source_manifest.json'))
    files
  end

  def source_digest(root)
    hashes = source_paths(root).to_h { |name| [name, Digest::SHA256.file(File.join(root, name)).hexdigest] }
    Digest::SHA256.hexdigest(JSON.generate(hashes))
  end

  def record(root:, top:, design:, verilog_path:)
    raise "Expected top #{top}" unless design.top_name == top
    unless design.provenance.values_at('frontend', 'lowering') == %w[ruby firrtl]
      raise "#{top} must be compiled from Ruby through FIRRTL"
    end
    unless design.source_map.key?(top) && design.source_map.values.all? { |kind| kind == :generated }
      raise "#{top} must use generated hardware for every raised module"
    end
    report = JSON.parse(File.read(File.join(root, 'import_report.json')))
    expected = report.fetch('source_import', report).fetch('modules').keys
    unless report.fetch('top') == top && expected.sort == design.source_map.keys.sort
      raise "#{top} hierarchy does not match the import report"
    end

    {
      'top' => top, 'frontend' => 'ruby', 'lowering' => 'firrtl', 'modules' => design.source_map.size,
      'ruby' => source_digest(root), 'firrtl' => Digest::SHA256.hexdigest(design.firrtl),
      'mlir' => Digest::SHA256.hexdigest(design.mlir), 'verilog' => Digest::SHA256.file(verilog_path).hexdigest
    }
  end

  def verify!(record, root:, top:)
    raise "Expected top #{top}" unless record.fetch('top') == top
    raise "#{top} is not a Ruby → FIRRTL build" unless record.values_at('frontend', 'lowering') == %w[ruby firrtl]
    raise "#{top} has stale web assets. Rebuild from #{root}" unless record.fetch('ruby') == source_digest(root)

    true
  end

  def verify_fresh!(assets, record, hierarchy)
    expected = JSON.parse(File.read(File.join(assets, 'provenance.json')))
    changed = (expected.keys | record.keys).reject { |key| expected[key] == record[key] }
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
    if fresh
      # Match the build entry point, dependencies and clean-process loading
      # of the release script without invoking Verilator or Emscripten.
      script = File.join(__dir__, id, 'build.rb')
      system({ 'CIRCT_WORKSPACE_ROOT' => workspace }, RbConfig.ruby, script, workspace, '--check', exception: true)
    end
    proof = fresh ? 'a fresh Ruby compilation and hierarchy' : 'the WebAssembly source digest'
    puts "#{id}: #{record.fetch('modules')} modules from #{relative} match #{proof}"
  end
end
