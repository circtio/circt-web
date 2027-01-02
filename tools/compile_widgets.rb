# frozen_string_literal: true

# Run from circt-workspace following web:generate. The system demos use
# the complete simulator's models. The small components are compiled with
# the very same backend and target. No hardware tooling runs in the browser.
require 'fileutils'
require 'json'
require 'open3'
require_relative 'raised_board'
require_relative '../widgets/rtl/adder'
require_relative '../widgets/rtl/gates'
require_relative '../widgets/rtl/counter'
require 'circt/sim/rust'
require 'circt/components'
require 'circt/examples/riscv'

abort 'Usage: ruby tools/compile_widgets.rb [--check]' unless [[], ['--check']].include?(ARGV)

source = File.expand_path('../assets/fixtures', __dir__)
destination = File.expand_path('../widgets/models', __dir__)
files = {
  'mos6502.rhdp' => File.join(source, 'mos6502/ir/mos6502.rhdp'),
  'riscv.rhdp' => File.join(source, 'riscv/ir/riscv.rhdp'),
  'cpu.rhdp' => File.join(source, 'cpu/ir/cpu_lib_hdl.rhdp'),
  'gameboy.rhdp' => File.join(source, 'gameboy/ir/gameboy.rhdp'),
  'gameboy.json' => File.join(source, 'gameboy/ir/gameboy.json')
}
circuits = {
  adder: FullAdder, gates: LogicGates, counter: Counter4,
  alu: CIRCT::HDL::ALU, register: CIRCT::HDL::Register, ram: CIRCT::HDL::RAM,
  hazard: CIRCT::Examples::RISCV::Pipeline::HazardUnit,
  forwarding: CIRCT::Examples::RISCV::Pipeline::ForwardingUnit
}
definitions = circuits.transform_values(&:elaborate)
definitions.each do |name, definition|
  design = RHDL::Codegen::CIRCT::Design.from_definition(definition, fresh: true)
  RaisedBoard.typed_ruby!(design.provenance, name)
  model = RHDL::Sim::Native::IR.compiled_model(design, backend: :compiler, target: 'wasm32-unknown-unknown')
  files["#{name}.rhdp"] = model.path
end

FileUtils.mkdir_p(destination) if ARGV.empty?
files.each do |name, input|
  abort "Missing #{input}. Run bundle exec rake web:generate first." unless File.file?(input)

  output = File.join(destination, name)
  if ARGV.empty?
    FileUtils.cp(input, output)
  elsif !File.file?(output) || !FileUtils.compare_file(input, output)
    abort "Stale widget model #{name}. Run bundle exec ruby web/tools/compile_widgets.rb."
  end
  puts "#{name} (#{File.size(input)} bytes)"
end

require_relative 'widget_probes'
require_relative 'widget_schematics'
probes = WidgetProbes.generate
{
  'probes.json' => probes,
  # The loader validates names without shipping Ruby excerpts to the host page.
  'probe_names.json' => JSON.generate(JSON.parse(probes).transform_values(&:keys)) + "\n",
  'schematics.json' => WidgetSchematics.generate(probes, definitions, source)
}.each do |name, contents|
  manifest = File.join(destination, name)
  if ARGV.empty?
    File.write(manifest, contents)
  elsif !File.file?(manifest) || File.read(manifest) != contents
    abort "Stale widget manifest #{name}. Run bundle exec ruby web/tools/compile_widgets.rb."
  end
  puts "#{name} (#{contents.bytesize} bytes)"
end

# Run each Ruby fixture in a separate process. The scripts also form the
# first half of the downloadable labs, so constants must stay isolated.
Dir.glob(File.expand_path('../widgets/books/*/program.rb', __dir__)).sort.each do |fixture|
  output = File.join(File.dirname(fixture), 'image.json')
  image, status = Open3.capture2(RbConfig.ruby, fixture, '--image')
  abort "Could not generate #{fixture}" unless status.success?
  JSON.parse(image)
  if ARGV.empty?
    File.write(output, image)
  elsif !File.file?(output) || File.read(output) != image
    abort "Stale #{output}. Run bundle exec ruby web/tools/compile_widgets.rb."
  end
  puts "#{File.basename(File.dirname(fixture))}/image.json (#{image.bytesize} bytes)"
end
