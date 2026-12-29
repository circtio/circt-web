# frozen_string_literal: true

require 'json'
require 'rhdl/codegen'

# Build explorer metadata from the same verified HW modules used to emit
# Verilog. CIRCT numbers input arguments first, then operation results.
module Ao486Hierarchy
  module_function

  def generate(normalized_core_mlir_path)
    circt = RHDL::Codegen::CIRCT
    bytecode = circt::Verifier.compile(File.read(normalized_core_mlir_path)).bytecode
    modules = circt::Host.read(bytecode)
    JSON.generate(expand(modules, 'ao486', 'ao486')) + "\n"
  end

  def signal(name, width)
    { kind: 'signal', name: name, width: width }
  end

  def expand(modules, name, instance_name)
    mod = modules.fetch(name)
    ports = mod.ports.map { |p| { name: p.name, direction: p.direction, width: p.width } }
    node = { name: instance_name, module_name: name, ports: ports }
    inputs, outputs = mod.ports.partition { |p| p.direction == :in }
    sources = inputs.each_with_index.to_h { |p, id| [id, signal(p.name, p.width)] }

    # Gather every driver before resolving feedback and forward references.
    mod.instances.each do |inst|
      attrs = inst.attributes
      inst.results.zip(attrs.fetch('resultNames')).each do |result, pin|
        sources[result.id] = signal("#{attrs.fetch('instanceName')}.#{pin}", result.width)
      end
    end

    # The top-level Avalon address goes through the A20 gate. Retain its
    # expression so the viewer can show dependencies without aliasing it.
    if name == 'ao486'
      mod.operations.each do |op|
        next unless %w[comb.extract comb.concat comb.and].include?(op.name)

        result = op.results.fetch(0)
        expr = { kind: op.name, width: result.width, operands: op.operands.map { |id| sources.fetch(id) } }
        expr[:low] = op.attributes.fetch('lowBit').to_i if op.name == 'comb.extract'
        sources[result.id] = expr
      end
    end

    # Only include connections the IR establishes. Leave internal logic,
    # constants and registers unconnected instead of matching names.
    output = mod.operations.find { |op| op.name == 'hw.output' }
    assigns = outputs.zip(output.operands).filter_map do |port, id|
      expr = sources[id]
      { target: port.name, expr: expr } if expr
    end
    node[:assigns] = assigns unless assigns.empty?
    return node if mod.instances.empty?

    node[:instances] = mod.instances.map do |inst|
      attrs = inst.attributes
      child = expand(modules, attrs.fetch('moduleName'), attrs.fetch('instanceName'))
      links = attrs.fetch('argNames').zip(inst.operands).filter_map do |pin, id|
        expr = sources[id]
        { port_name: pin, direction: :in, signal: expr } if expr
      end
      attrs.fetch('resultNames').each do |pin|
        links << { port_name: pin, direction: :out, signal: "#{child[:name]}.#{pin}" }
      end
      child.merge(connections: links)
    end
    node
  end
end
