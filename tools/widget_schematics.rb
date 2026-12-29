# frozen_string_literal: true

require 'json'
require 'set'
require 'circt/examples/cpu8'
require 'circt/examples/mos6502'
require 'circt/examples/apple2'
require 'circt/examples/gameboy'
require 'circt/examples/riscv'
require 'rhdl/codegen/schematic/schematic'

# Each widget probe shows one connection on the measured net. Resolve the
# endpoints at build time so the browser never has to load a system netlist.
module WidgetSchematics
  IR = RHDL::Codegen::CIRCT::IR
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
      @assigns = @circuit.behavior_to_circt_assigns.fetch(:assigns).to_h { |a| [a.target.to_s, a.expr] }
      @drivers = {}
      @circuit._connection_defs.each do |connection|
        dest = connection.fetch(:dest)
        targets = dest.is_a?(Array) && dest.first.is_a?(Array) ? dest : [dest]
        targets.each { |target| @drivers[pin_name(target)] = pin_name(connection.fetch(:source)) }
      end
      # A direct assignment preserves the signal between named ports.
      @assigns.each { |target, expr| @drivers[target] = expr.name.to_s if expr.is_a?(IR::Signal) }
      @loads = @drivers.keys.group_by { |target| @drivers.fetch(target) }
    end

    def route(net, bits)
      raise "Probe width mismatch for #{@label}.#{net}" unless @widths.fetch(net) == bits

      io = @graph.endpoints(net, 'io_port').first
      return io if io && io.first[:block] == 'Input'

      origin = driver(net)
      from = output_pin(origin) || assignment(origin)&.first
      to = input_pin(net) || downstream_pin(net) || io&.first || consumer(net)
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

    def pin_name(pin)
      Array(pin).join('__')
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
      @graph.endpoints(net, 'assign_target').first || rtl.endpoints(net, 'assign_target').first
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
      connections = rtl.endpoints(net, 'assign_source') if connections.empty? && (@assigns.key?(net) || @drivers.key?(net))
      # Select the writeback and store paths exercised by the RISC-V demos.
      preferred = { 'alu_result' => '= rd_data', 'data_page_fault' => '= data_we' }[net]
      chosen = connections.find { |_driver, load| load[:block] == preferred }
      (chosen || connections.first)&.last
    end

    # Lowering inlines locals such as CPU8.indirect_addr and RISC-V.trap_cause.
    # Render their original Ruby expressions with the same schematic exporter
    # and live-name filter. Use the probe widths validated against the model,
    # since schematic assignment edges can have a one-bit placeholder width.
    def rtl
      @rtl ||= begin
        cache = {}
        assigns = @assigns.map do |target, expr|
          value = RHDL::Codegen::CIRCT::ModuleView.serialize_runtime_expr(expr, expr_cache: cache)
          { target: target, expr: value }
        end
        hierarchy = RHDL::Codegen::Schematic.deep_stringify_keys(
          name: @ir.fetch('name'), instance_name: 'top', assigns: assigns
        )
        result = RHDL::Codegen::Schematic.bundle(hierarchy: hierarchy, sim_ir: @ir)
        Schematic.new(RHDL::Codegen::Schematic.deep_stringify_keys(result.fetch(:components).first), @label)
      end
    end
  end

  def self.gate(expr)
    return 'NOT' if expr.is_a?(IR::UnaryOp) && expr.op == :~ && expr.operand.is_a?(IR::Signal)
    return "N#{gate(expr.operand)}" if expr.is_a?(IR::UnaryOp) && expr.op == :~

    { :^ => 'XOR', :& => 'AND', :| => 'OR' }.fetch(expr.op)
  end

  def self.component_route(circuit, net, bits)
    port = circuit._ports.find { |p| p.name.to_s == net }
    raise "Unknown #{bits}-bit pin #{circuit}.#{net}" unless port && port.width == bits

    pin = { block: circuit.name.split('::').last, port: net }
    if [LogicGates, FullAdder].include?(circuit)
      assigns = circuit.behavior_to_circt_assigns.fetch(:assigns)
      source = assigns.find { |a| a.target.to_s == net }
      loads = assigns.select { |a| IR.references_signal?(a.expr, net) }
      load = loads.find { |a| !source || gate(a.expr) != gate(source.expr) } || loads.first
      return [
        { block: source ? gate(source.expr) : 'Input', port: net },
        { block: load ? gate(load.expr) : 'Output', port: net }
      ]
    end
    return [{ block: 'Input', port: net }, pin] if port.direction == :in

    [pin, { block: 'Output', port: net }]
  end

  def self.generate(probes, circuits, root)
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
                    %i[forwarding hazard].find { |id| circuits.fetch(id)._ports.any? { |pin| pin.name.to_s == net } }
                  else
                    demo.to_sym
                  end
          from, to = component_route(circuits.fetch(model), net, bits)
        end
        [key, { net: net, bits: bits, from: from, to: to }]
      end
      [demo, entries]
    end
    JSON.pretty_generate(routes) + "\n"
  end
end
