# frozen_string_literal: true

require 'json'
require 'set'
require 'circt/examples/cpu8'
require 'circt/examples/mos6502'
require 'circt/examples/apple2'
require 'circt/examples/gameboy'
require 'circt/examples/riscv'

# Each widget probe shows one connection on the measured net. Resolve the
# endpoints at build time so the browser never has to load a system netlist.
module WidgetSchematics
  SYSTEMS = {
    'cpu' => [CIRCT::Examples::CPU8::CPU, 'CPU8'],
    'mos6502' => [CIRCT::Examples::MOS6502::CPU, 'MOS 6502'],
    'apple2' => [CIRCT::Examples::Apple2::Apple2, 'Apple II'],
    'gameboy' => [CIRCT::Examples::GameBoy::Gameboy, 'Game Boy'],
    'riscv' => [CIRCT::Examples::RISCV::CPU, 'RISC-V']
  }.freeze

  # Match the sampled pin names in widgets/<runner>/machine.ts. On the 6502,
  # addr is sampled before the edge and nextAddr after it. data_in holds the
  # completed low-phase read. The two addresses are the same physical pin.
  ALIASES = {
    'cpu' => { 'zero' => 'zero_flag_out' },
    'mos6502' => {
      'addr' => 'addr', 'data' => 'data_in', 'nextAddr' => 'addr', 'pc' => 'reg_pc',
      'opcode' => 'decoder__opcode', 'mode' => 'decoder__addr_mode', 'baseCycles' => 'decoder__cycles_base',
      'loadLo' => 'ir__load_operand_lo', 'loadHi' => 'ir__load_operand_hi', 'operand' => 'ir__operand',
      'latch' => 'alatch_addr', 'ptrHi' => 'acalc_ptr_addr_hi', 'effective' => 'agen_eff_addr'
    },
    'apple2' => {
      'addr' => 'ram_addr', 'we' => 'ram_we', 'byte' => 'd', 'pc' => 'pc_debug',
      'opcode' => 'opcode_debug', 'a' => 'a_debug', 'x' => 'x_debug',
      'y' => 'y_debug', 'p' => 'p_debug'
    }
  }.freeze

  # Index the actual wire endpoints, including the exporter's labels for
  # assignment symbols. External pins reverse direction at the IC boundary.
  class Schematic
    def initialize(component, label)
      graph = component.fetch('schematic')
      symbols = graph.fetch('symbols').to_h { |s| [s.fetch('id'), s] }
      @pins = graph.fetch('pins').to_h do |pin|
        symbol = symbols.fetch(pin.fetch('symbol_id'))
        block = case symbol.fetch('type')
                when 'focus' then label
                when 'io' then symbol.fetch('direction') == 'in' ? 'Input' : 'Output'
                else symbol.fetch('label')
                end
        [pin.fetch('id'), { block: block, port: pin.fetch('name') }]
      end
      @wires = graph.fetch('wires').group_by { |wire| wire['live_name'] }
    end

    def endpoints(net, kind)
      @wires.fetch(net, []).filter_map do |wire|
        next unless wire.fetch('kind') == kind

        [@pins.fetch(wire.fetch('from_pin_id')), @pins.fetch(wire.fetch('to_pin_id'))]
      end
    end
  end

  class System
    def initialize(root, name)
      @circuit, @label = SYSTEMS.fetch(name)
      dir = File.join(root, name, 'ir')
      @ir = JSON.parse(File.read(File.join(dir, name == 'cpu' ? 'cpu_lib_hdl.json' : "#{name}.json")))
      @widths = @ir.values_at('ports', 'nets', 'regs').flatten.to_h { |p| [p.fetch('name'), p.fetch('width')] }
      @bundle = JSON.parse(File.read(File.join(dir, "#{name}_schematic.json")))
      top = @bundle.fetch('components').find { |c| c.fetch('path') == @bundle.fetch('top_path') }
      raise "Mismatched schematic for #{name}" unless top.fetch('component_class') == @circuit.name

      @graph = Schematic.new(top, @label)
      # Read the same verified connections used by the live simulator. A
      # child pin is spelled instance.port in the hierarchy and instance__port
      # in the flat signal directory. Only direct wires are aliases.
      hierarchy = JSON.parse(File.read(File.join(dir, "#{name}_hier.json")))
      @drivers = {}
      hierarchy.fetch('instances').each do |child|
        child.fetch('connections').each do |pin|
          next unless pin.fetch('direction') == 'in'

          connect("#{child.fetch('name')}__#{pin.fetch('port_name')}", pin.fetch('signal'))
        end
      end
      hierarchy.fetch('assigns').each { |assign| connect(assign.fetch('target'), assign.fetch('expr')) }
      @loads = @drivers.keys.group_by { |target| @drivers.fetch(target) }
    end

    def route(net, bits)
      raise "Probe width mismatch for #{@label}.#{net}" unless @widths.fetch(net) == bits

      io = @graph.endpoints(net, 'io_port').first
      return io if io && io.first[:block] == 'Input'

      origin = driver(net)
      from = output_pin(origin) || assignment(origin)&.first
      to = input_pin(net) || downstream_pin(net)
      to ||= downstream_pin(origin) if origin != net
      to ||= io&.first || consumer(net)
      # A child output such as ALU carry may only be observed for debugging.
      # In that case show the assignment inside the child that drives the pin.
      if !to && output_pin(net)
        block = @bundle.fetch('components').find { |c| c.fetch('path') == from.fetch(:block) }
        local = Schematic.new(block, from.fetch(:block)).endpoints(net, 'assign_target').first
        return local if local
      end
      to ||= assignment(net)&.last || @graph.endpoints(net, 'child_port').first&.last
      raise "No verified connection for #{@label}.#{net}" unless from && to

      [from, to]
    end

    private

    def connect(target, expr)
      return unless expr.fetch('kind') == 'signal'

      @drivers[target] = expr.fetch('name').gsub('.', '__')
    end

    def driver(net)
      seen = Set.new
      while @drivers.key?(net)
        raise "Alias cycle at #{@label}.#{net}" unless seen.add?(net)

        net = @drivers.fetch(net)
      end
      net
    end

    def output_pin(net)
      pair = @graph.endpoints(net, 'child_port').first
      pair.first if pair && pair.first[:block] != @label
    end

    def input_pin(net)
      pair = @graph.endpoints(net, 'child_port').first
      pair.last if pair && pair.last[:block] != @label
    end

    def assignment(net)
      @graph.endpoints(net, 'assign_target').first
    end

    def downstream_pin(net)
      # Follow only direct aliases. For fanout, prefer the closest child pin
      # over a more distant consumer reached through additional assignments.
      targets = @loads.fetch(net, []).dup
      visited = Set.new
      until targets.empty?
        target = targets.shift
        next unless visited.add?(target)

        input = input_pin(target)
        return input if input

        targets.concat(@loads.fetch(target, []))
      end
      nil
    end

    def consumer(net)
      connections = @graph.endpoints(net, 'assign_source')
      # Select the writeback and store paths exercised by the RISC-V demos.
      preferred = { 'alu_result' => '= rd_data', 'data_page_fault' => '= data_we' }[net]
      chosen = connections.find { |_driver, load| load[:block] == preferred }
      (chosen || connections.first)&.last
    end
  end

  # Inspect primitive edges before FIRRTL folds shared terms and implements
  # NOT as XOR with one. The IDs are local to the exact definition compiled
  # into the widget's execution plan.
  def self.gate(items, id)
    primitive = items.fetch(id)
    operation = primitive.fetch(:name)
    return operation.to_s.upcase unless operation == :not

    input = items.fetch(primitive.fetch(:args).first)
    input.fetch(:op) == :prim ? "N#{input.fetch(:name).to_s.upcase}" : 'NOT'
  end

  def self.component_route(definition, net, bits)
    circuit = definition.klass
    port = definition.ports[net.to_sym]
    raise "Unknown #{bits}-bit pin #{circuit}.#{net}" unless port && port.width == bits

    pin = { block: circuit.name.split('::').last, port: net }
    if [LogicGates, FullAdder].include?(circuit)
      items = definition.items
      links = definition.body.select { |stmt| stmt[:op] == :connect }
      source = links.find { |link| link[:dst] == port.id }&.fetch(:src)
      # An output can be read back within the same logic block. Its
      # consumers point to the value ID that drives it.
      loads = links.map { |link| link.fetch(:src) }.select do |id|
        items.fetch(id).fetch(:args).include?(source || port.id)
      end
      load = loads.find { |id| !source || gate(items, id) != gate(items, source) } || loads.first
      return [
        { block: source ? gate(items, source) : 'Input', port: net },
        { block: load ? gate(items, load) : 'Output', port: net }
      ]
    end
    return [{ block: 'Input', port: net }, pin] if definition.items.fetch(port.id).fetch(:op) == :input

    [pin, { block: 'Output', port: net }]
  end

  def self.generate(probes, definitions, root)
    routes = JSON.parse(probes).to_h do |demo, pins|
      system = System.new(root, demo) if SYSTEMS.key?(demo)
      entries = pins.to_h do |key, probe|
        net = ALIASES.dig(demo, key) || key
        bits = probe.fetch('bits')
        if system
          from, to = system.route(net, bits)
        else
          # Both units have a MEM rd input. Use its forwarding-unit probe.
          model = if demo == 'pipeline'
                    %i[forwarding hazard].find { |id| definitions.fetch(id).ports.key?(net.to_sym) }
                  else
                    demo.to_sym
                  end
          from, to = component_route(definitions.fetch(model), net, bits)
        end
        [key, { net: net, bits: bits, from: from, to: to }]
      end
      [demo, entries]
    end
    JSON.pretty_generate(routes) + "\n"
  end
end
