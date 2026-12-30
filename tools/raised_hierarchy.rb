# frozen_string_literal: true

require 'json'

# Build explorer metadata from the same verified HW modules used to emit
# Verilog. CIRCT numbers input arguments first, then operation results.
module RaisedHierarchy
  module_function

  def generate(design, depth: nil)
    top = design.top_name
    JSON.generate(expand(design.hierarchy, top, top, depth)) + "\n"
  end

  def signal(name, width)
    { kind: 'signal', name: name, width: width }
  end

  def expand(modules, name, instance_name, depth)
    mod = modules.fetch(name)
    ports = mod.ports.map { |p| { name: p.name, direction: p.direction, width: p.width } }
    node = { name: instance_name, module_name: name, ports: ports }
    return node if depth == 0

    inputs, outputs = mod.ports.partition { |p| p.direction == :in }
    sources = inputs.each_with_index.to_h { |p, id| [id, signal(p.name, p.width)] }

    # Gather every driver before resolving feedback and forward references.
    mod.instances.each do |inst|
      attrs = inst.attributes
      inst.results.zip(attrs.fetch('resultNames')).each do |result, pin|
        sources[result.id] = signal("#{attrs.fetch('instanceName')}.#{pin}", result.width)
      end
    end

    # FIRRTL preserves named nets as transparent hw.wire nodes. Their
    # drivers can appear later in a HW graph, so resolve them on demand.
    drivers = {}
    mod.operations.each do |op|
      next unless op.name == 'hw.wire' || (name == 'ao486' && %w[comb.extract comb.concat comb.and].include?(op.name))

      drivers[op.results.fetch(0).id] = op
    end
    resolve = lambda do |id|
      return sources[id] if sources.key?(id)

      sources[id] = nil # Break cycles without fabricating aliases.
      op = drivers[id]
      next unless op

      operands = op.operands.map(&resolve)
      next if operands.any?(&:nil?)

      if op.name == 'hw.wire'
        sources[id] = operands.fetch(0)
      else
        # A20 gates the Avalon address. Show the dependency without
        # treating the ungated address as a sample of the public pin.
        expr = { kind: op.name, width: op.results.first.width, operands: operands }
        expr[:low] = op.attributes.fetch('lowBit').to_i if op.name == 'comb.extract'
        sources[id] = expr
      end
    end

    # Only include connections the IR establishes. Leave internal logic,
    # constants and registers unconnected instead of matching names.
    output = mod.operations.find { |op| op.name == 'hw.output' }
    assigns = outputs.zip(output.operands).filter_map do |port, id|
      expr = resolve.call(id)
      { target: port.name, expr: expr } if expr
    end
    node[:assigns] = assigns unless assigns.empty?
    return node if mod.instances.empty?

    node[:instances] = mod.instances.map do |inst|
      attrs = inst.attributes
      child = expand(modules, attrs.fetch('moduleName'), attrs.fetch('instanceName'), depth && depth - 1)
      links = attrs.fetch('argNames').zip(inst.operands).filter_map do |pin, id|
        expr = resolve.call(id)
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
