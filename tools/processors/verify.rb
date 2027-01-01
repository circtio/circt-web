# frozen_string_literal: true

require 'tmpdir'
require_relative '../raised_board'

# The release archive and the workspace both have the editable design
# available. Hash their sorted relative paths so moved files are detected
# even in a checkout without the vendor submodules.
module ProcessorSources
  IDS = %w[boom a2o sparc_t2 sparc_t1 nvdla].freeze
  module_function

  def verify!(id, workspace, fresh: false)
    raise ArgumentError, "Unknown processor #{id}" unless IDS.include?(id)

    base = File.join(workspace, 'examples', id)
    record = JSON.parse(File.read(File.join(__dir__, '../../assets/processors', id, 'provenance.json')))
    inputs = record.fetch('workspace')
    design = id == 'sparc_t1' ? 'raised' : 'system'
    root = File.join(base, design)
    names = Dir.glob('**/*', base: root).reject { |p| File.directory?(File.join(root, p)) }.sort
    digest = Digest::SHA256.hexdigest(JSON.generate(RaisedBoard.hashes(root, names)))
    RaisedBoard.typed_ruby!(record, id)
    unless record.fetch('id') == id && inputs.values_at('design', 'sha256') == [design, digest]
      raise "#{id} web model does not match the editable design in #{root}"
    end
    drivers = inputs.fetch('drivers')
    raise "#{id} board driver changed" unless RaisedBoard.hashes(base, drivers.keys) == drivers

    verify_export!(id, base, workspace, record) if fresh
    puts "#{id} matches #{names.count { |p| p.end_with?('.rb') }} editable files and the board sources"
  end

  def verify_export!(id, base, workspace, record)
    command = File.join(base, 'bin', id.tr('_', '-'))
    Dir.mktmpdir do |tmp|
      out = File.join(tmp, 'export')
      flags = id == 'sparc_t1' ? [] : ['--system']
      system(RbConfig.ruby, command, 'export', *flags, '--out', out, chdir: workspace, exception: true)
      receipt = JSON.parse(File.read(File.join(out, 'provenance.json')))
      RaisedBoard.typed_ruby!(receipt, id)
      raise "#{id} export names a different design" unless receipt.fetch('design') == record.fetch('design')
      %w[fir sv].each do |extension|
        name = "#{record.fetch('design')}.#{extension}"
        digest = Digest::SHA256.file(File.join(out, name)).hexdigest
        unless digest == record.fetch('rtl').fetch(name) && digest == receipt.fetch('rtl').fetch(name)
          raise "#{id} differs from a fresh Ruby export of #{name}"
        end
      end
    end
  end
end

if $PROGRAM_NAME == __FILE__
  fresh = ARGV.delete('--fresh')
  workspace = File.expand_path(ARGV.shift || File.join(__dir__, '../../../..'))
  (ARGV.empty? ? ProcessorSources::IDS : ARGV).each do |id|
    ProcessorSources.verify!(id, workspace, fresh: fresh)
  end
end
