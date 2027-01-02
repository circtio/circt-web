# frozen_string_literal: true

require 'json'
require 'open3'
require 'ripper'

# Resolve display labels to the actual Ruby lines while compiling the models.
# A changed or moved definition fails --check along with stale execution plans.
module WidgetProbes
  ROOT = File.expand_path('../..', __dir__)

  # A mux, case table or sequential block often spans several lines. Ask
  # Ruby where the statement ends instead of counting parentheses in comments.
  def self.statement(lines, index, file)
    indent = lines[index][/\A\s*/]
    code = +''
    lines[index, 64].each_with_index do |line, offset|
      code << "\n" unless offset.zero?
      code << line.delete_prefix(indent)
      next unless Ripper.sexp(code)

      range = "L#{index + 1}"
      range << "-L#{index + offset + 1}" unless offset.zero?
      return [code, range]
    end
    raise "Incomplete or oversized statement at #{file}:#{index + 1}"
  end

  def self.source(project, file, rows)
    path = File.join(ROOT, project, file)
    revision = if project == 'circt-web'
                 'main' # The teaching circuits travel with the embed itself.
               else
                 out, status = Open3.capture2('git', '-C', File.join(ROOT, project), 'rev-parse', 'HEAD')
                 raise "Cannot determine #{project} revision" unless status.success?
                 out.strip
               end
    lines = File.readlines(path, chomp: true)
    rows.to_h do |name, (label, bits, match)|
      index = lines.index { |line| line.lstrip.start_with?(match) }
      raise "Missing #{match} in #{file}" unless index
      code, range = statement(lines, index, file)
      [name, {
        label: label, bits: bits, code: code,
        url: "https://github.com/circtio/#{project}/blob/#{revision}/#{file}##{range}"
      }]
    end
  end

  def self.component(file, rows)
    source('circt-rb', "gems/circt-components/lib/rhdl/hdl/#{file}.rb", rows)
  end

  def self.example(name, file, rows)
    source('circt-rb-examples', "gems/circt-#{name}/lib/circt/examples/#{name}/hdl/#{file}.rb", rows)
  end

  def self.generate
    gates = %w[xor and or not nand nor].to_h { |op| ["#{op}_out", [op.upcase, 1, "#{op}_out <="]] }
    data = {
      gates: source('circt-web', 'widgets/rtl/gates.rb', gates.merge(
        a: ['Input A', 1, 'input :a'], b: ['Input B', 1, 'input :b']
      )),
      adder: source('circt-web', 'widgets/rtl/adder.rb', {
        sum: ['Sum', 1, 'sum <='], cout: ['Carry', 1, 'cout <='], propagate_bit: ['Propagate', 1, 'propagate_bit <='],
        generate_bit: ['Generate', 1, 'generate_bit <='], carry_in_bit: ['P & Cin', 1, 'carry_in_bit <='],
        a: ['Input A', 1, 'input :a'], b: ['Input B', 1, 'input :b'], cin: ['Carry in', 1, 'input :cin']
      }),
      counter: source('circt-web', 'widgets/rtl/counter.rb', {
        count: ['Count', 4, 'count <='], rst: ['Reset', 1, 'input :rst']
      }),
      alu: component('arithmetic/alu', {
        result: ['Result', 8, 'result <='], overflow: ['Overflow', 1, 'overflow <='], cout: ['Carry', 1, 'cout <='],
        a: ['Input A', 8, 'input :a'], b: ['Input B', 8, 'input :b'], op: ['Opcode', 4, 'input :op'],
        zero: ['Zero', 1, 'zero <='], negative: ['Sign', 1, 'negative <='], cin: ['Carry in', 1, 'input :cin']
      }),
      ram: component('memory/ram', {
        dout: ['Data out', 8, 'async_read'], addr: ['Address', 8, 'input :addr'],
        din: ['Data in', 8, 'sync_write'], we: ['Write en.', 1, 'input :we']
      }),
      register: component('sequential/register', {
        q: ['Stored', 8, 'q <='], d: ['Data', 8, 'input :d'], en: ['Enable', 1, 'input :en'],
        rst: ['Reset', 1, 'sequential clock:']
      }),
      pipeline: example('riscv', 'pipeline/forwarding_unit', {
        forward_a: ['Bypass A', 2, 'forward_a <='], forward_b: ['Bypass B', 2, 'forward_b <='],
        ex_rs1_addr: ['EX rs1', 5, 'input :ex_rs1_addr'], mem_rd_addr: ['MEM rd', 5, 'input :mem_rd_addr'],
        wb_rd_addr: ['WB rd', 5, 'input :wb_rd_addr'], ex_rs2_addr: ['EX rs2', 5, 'input :ex_rs2_addr'],
        mem_reg_write: ['MEM write', 1, 'input :mem_reg_write'], wb_reg_write: ['WB write', 1, 'input :wb_reg_write']
      }).merge(example('riscv', 'pipeline/hazard_unit', {
        stall: ['Stall', 1, 'stall <='], flush_if_id: ['IF flush', 1, 'flush_if_id <='],
        flush_id_ex: ['ID flush', 1, 'flush_id_ex <='], branch_taken: ['Branch', 1, 'redirect ='],
        ex_mem_read: ['Load', 1, 'load_use_hazard ='], id_rs1_addr: ['ID rs1', 5, 'input :id_rs1_addr'],
        id_rs2_addr: ['ID rs2', 5, 'input :id_rs2_addr'], ex_rd_addr: ['EX rd', 5, 'input :ex_rd_addr'],
        mem_mem_read: ['MEM read', 1, 'input :mem_mem_read'], jump: ['Jump', 1, 'input :jump']
      })),
      cpu: example('cpu8', 'cpu/cpu', {
        pc_out: ['PC', 16, 'port :pc_current => :pc_out'], acc_out: ['ACC', 8, 'port [:acc, :q]'],
        state_out: ['State', 8, 'port :ctrl_state => :state_out'], mem_addr: ['Address', 16, 'mem_addr <='],
        mem_write_en: ['Write', 1, 'port :ctrl_mem_write_en => :mem_write_en'],
        mem_data_out: ['Data out', 8, 'mem_data_out <='], alu__result: ['Result', 8, 'port [:alu, :result]'],
        alu__a: ['Input A', 8, 'port :acc_out => [:alu, :a]'], alu__b: ['Input B', 8, 'port :alu_b_input =>'],
        acc__en: ['Load ACC', 1, 'port :ctrl_acc_load_en =>'],
        mem_read_en: ['Read', 1, 'port :ctrl_mem_read_en => :mem_read_en'],
        mem_data_latched: ['Read data', 8, 'port [:mem_data_reg, :q]'],
        indirect_addr: ['Indirect', 16, 'indirect_addr <='],
        decoder__instruction: ['IR', 8, 'port :instruction_reg => [:decoder, :instruction]'],
        zero: ['Zero flag', 1, 'port :zero_flag_reg_out => :zero_flag_out'],
        pc_next: ['Next PC', 16, 'pc_next <='], pc_update_en: ['Load PC', 1, 'pc_update_en <='],
        dec_instr_length: ['Length', 2, 'port [:decoder, :instr_length]'],
        ctrl_pc_inc_en: ['Advance PC', 1, 'port [:ctrl, :pc_inc_en]'],
        operand_lo: ['Operand', 8, 'port [:op_lo_reg, :q]'],
        mem_data_in: ['Data in', 8, 'port :mem_data_in => [:instr_reg, :d]'],
        ctrl_instr_latch_en: ['Load IR', 1, 'port :ctrl_instr_latch_en => [:instr_reg, :en]'],
        ctrl_pc_load_en: ['Redirect', 1, 'port [:ctrl, :pc_load_en]'], dec_ret: ['Return', 1, 'port [:decoder, :ret]'],
        decoder__pc_src: ['PC source', 2, 'port [:decoder, :pc_src]'],
        halted: ['Halted', 1, 'port :ctrl_halted => :halted']
      }).merge(example('cpu8', 'cpu/instruction_decoder', {
        decoder__sta_indirect: ['STA ind.', 1, 'sta_indirect <=']
      })).merge(component('arithmetic/alu', {
        alu__cout: ['Carry', 1, 'cout <='], alu__overflow: ['Overflow', 1, 'overflow <=']
      })),
      mos6502: example('mos6502', 'cpu', {
        addr: ['Address', 16, 'addr <='], data: ['Read data', 8, 'input :data_in'],
        opcode: ['Opcode', 8, 'port :ir_opcode => [:decoder, :opcode]'],
        loadLo: ['Load lo', 1, 'port :ctrl_load_operand_lo =>'], loadHi: ['Load hi', 1, 'port :ctrl_load_operand_hi =>'],
        latch: ['Latch', 16, 'port [:addr_latch, :addr]'], nextAddr: ['Next addr', 16, 'addr <='],
        pc: ['PC', 16, 'reg_pc <='], state: ['Bus state', 8, 'state <='],
        sync: ['SYNC', 1, 'sync <='], rw: ['R/W', 1, 'rw <='],
        data_out: ['Write data', 8, 'data_out <='], reg_a: ['A', 8, 'reg_a <='], reg_x: ['X', 8, 'reg_x <='],
        reg_sp: ['SP', 8, 'reg_sp <='], reg_p: ['Status', 8, 'reg_p <=']
      }).merge(example('mos6502', 'instruction_decoder', {
        mode: ['Mode', 4, 'addr_mode <='], baseCycles: ['Base cyc.', 3, 'cycles_base <=']
      })).merge(example('mos6502', 'registers/instruction_register', {
        operand: ['Operand', 16, 'operand <=']
      })).merge(example('mos6502', 'address_gen/indirect_address_calc', {
        ptrHi: ['High addr', 16, 'ptr_addr_hi <=']
      })).merge(example('mos6502', 'address_gen/address_generator', {
        effective: ['Effective', 16, 'eff_addr <=']
      })),
      apple2: example('apple2', 'apple2', {
        addr: ['Address', 16, 'ram_addr <='], we: ['Write', 1, 'ram_we <='], byte: ['Data', 8, 'd <='],
        pc: ['PC', 16, 'port [:cpu, :debug_pc]'], opcode: ['Opcode', 8, 'port [:cpu, :debug_opcode]'],
        a: ['A', 8, 'port [:cpu, :debug_a]'], x: ['X', 8, 'port [:cpu, :debug_x]'],
        y: ['Y', 8, 'port [:cpu, :debug_y]'], p: ['Status', 8, 'port [:cpu, :debug_p]'],
        reset: ['Reset', 1, 'port :reset => [:cpu, :reset]'], speaker: ['Speaker', 1, 'port [:speaker_toggle, :speaker]'],
        ps2_clk: ['PS/2 clock', 1, 'port :ps2_clk =>'], ps2_data: ['PS/2 data', 1, 'port :ps2_data =>'],
        ram_do: ['RAM read', 8, 'input :ram_do']
      }),
      gameboy: example('gameboy', 'gameboy', {
        debug_pc: ['PC', 16, 'port [:gb_core, :debug_cpu_pc]'], debug_ir: ['Opcode', 8, 'port [:gb_core, :debug_ir]'],
        audio_l: ['Audio L', 16, 'port [:gb_core, :audio_l]'], audio_r: ['Audio R', 16, 'port [:gb_core, :audio_r]'],
        debug_sp: ['SP', 16, 'port [:gb_core, :debug_sp]'],
        debug_acc: ['A', 8, 'port [:gb_core, :debug_cpu_acc]'], debug_t_state: ['T state', 3, 'port [:gb_core, :debug_t_state]'],
        joystick: ['Joypad', 8, 'input :joystick'], debug_clken: ['Clock en.', 1, 'port [:gb_core, :debug_clken]'],
        boot_rom_addr: ['ROM addr', 8, 'port [:gb_core, :boot_rom_addr]'],
        debug_f: ['Flags', 8, 'port [:gb_core, :debug_f]'], debug_b: ['B', 8, 'port [:gb_core, :debug_b]'],
        debug_h: ['H', 8, 'port [:gb_core, :debug_h]'], debug_l: ['L', 8, 'port [:gb_core, :debug_l]'],
        debug_m_cycle: ['M cycle', 3, 'port [:gb_core, :debug_m_cycle]'],
        debug_halt_n: ['HALT n', 1, 'port [:gb_core, :debug_halt_n]'],
        debug_bus_a: ['ALU A', 8, 'port [:gb_core, :debug_bus_a]'], debug_bus_b: ['ALU B', 8, 'port [:gb_core, :debug_bus_b]'],
        debug_alu_op: ['ALU op', 4, 'port [:gb_core, :debug_alu_op]'],
        debug_alu_result: ['ALU result', 8, 'port [:gb_core, :debug_alu_result]'],
        ext_bus_addr: ['Cart addr', 15, 'port [:gb_core, :ext_bus_addr]'],
        ext_bus_a15: ['Cart A15', 1, 'port [:gb_core, :ext_bus_a15]'],
        cart_rd: ['Cart read', 1, 'port [:gb_core, :cart_rd]'], cart_wr: ['Cart write', 1, 'port [:gb_core, :cart_wr]'],
        cart_do: ['From cart', 8, 'port :cart_do =>'], cart_di: ['To cart', 8, 'port [:gb_core, :cart_di]'],
        lcd_ce: ['LCD clock', 1, 'lcd_ce <='], lcd_clkena: ['Pixel en.', 1, 'port [:gb_core, :lcd_clkena]'],
        lcd_mode: ['LCD mode', 2, 'port [:gb_core, :lcd_mode]']
      }).merge(example('gameboy', 'gb', {
        lcd_data_gb: ['Shade', 2, 'port [:video_unit, :lcd_data_gb]'], lcd_on: ['LCD', 1, 'port [:video_unit, :lcd_on]'],
        lcd_vsync: ['VSync', 1, 'port [:video_unit, :lcd_vsync]'], boot_rom_do: ['ROM data', 8, 'boot_do <=']
      })),
      riscv: example('riscv', 'cpu', {
        debug_pc: ['PC', 32, 'debug_pc <='], debug_inst: ['Word', 32, 'debug_inst <='],
        inst_addr: ['Fetch addr', 32, 'inst_addr <='], inst_data: ['Fetch word', 32, 'input :inst_data'],
        data_re: ['Load', 1, 'data_re <='], data_rdata: ['Read data', 32, 'input :data_rdata'],
        irq_external: ['Ext. IRQ', 1, 'input :irq_external'],
        pc_next: ['Next PC', 32, 'pc_next <='], branch_target: ['Target', 32, 'branch_target <='],
        branch_taken: ['Compare', 1, 'port [:branch_cond, :branch_taken]'],
        rs1_data: ['rs1', 32, 'port [:regfile, :rs1_data]'], alu_result: ['ALU', 32, 'port [:alu, :result]'],
        rd_data: ['Writeback', 32, 'rd_data <='], reg_write_final: ['Write rd', 1, 'reg_write_final <='],
        data_we: ['Store', 1, 'data_we <='], data_addr: ['Address', 32, 'data_addr <='],
        data_wdata: ['Data', 32, 'data_wdata <='], data_ptw_addr1: ['L1 addr', 32, 'data_ptw_addr1 <='],
        data_ptw_addr0: ['L0 addr', 32, 'data_ptw_addr0 <='], data_eff_perm_w: ['Permit W', 1, 'data_eff_perm_w ='],
        data_ptw_pte1: ['L1 PTE', 32, 'input :data_ptw_pte1'], data_ptw_pte0: ['L0 PTE', 32, 'input :data_ptw_pte0'],
        data_page_fault: ['Page fault', 1, 'data_page_fault ='],
        trap_taken: ['Trap', 1, 'trap_taken ='], trap_cause: ['Cause', 32, 'trap_cause ='],
        trap_tval: ['Value', 32, 'trap_tval ='],
        rs1: ['rs1 index', 5, 'port [:decoder, :rs1]'], rs2: ['rs2 index', 5, 'port [:decoder, :rs2]'],
        rd: ['rd index', 5, 'port [:decoder, :rd]'], rs2_data: ['rs2', 32, 'port [:regfile, :rs2_data]'],
        imm: ['Immediate', 32, 'port [:imm_gen, :imm]'], alu_a: ['ALU A', 32, 'alu_a <='], alu_b: ['ALU B', 32, 'alu_b <='],
        branch: ['Branch', 1, 'port [:decoder, :branch]'], pc_plus4: ['Sequential', 32, 'pc_plus4 <='],
        data_vaddr: ['Virtual', 32, 'data_vaddr ='], data_paddr: ['Physical', 32, 'data_paddr ='],
        data_funct3: ['Size', 3, 'data_funct3 <='], satp_translate: ['Translate', 1, 'satp_translate ='],
        priv_mode: ['Privilege', 2, 'port [:priv_mode_reg, :mode]'],
        debug_x1: ['x1', 32, 'port [:regfile, :debug_x1]'], debug_x2: ['x2', 32, 'port [:regfile, :debug_x2]'],
        debug_x10: ['x10', 32, 'port [:regfile, :debug_x10]'], debug_x11: ['x11', 32, 'port [:regfile, :debug_x11]']
      })
    }
    JSON.pretty_generate(data) + "\n"
  end
end

# The workspace pins the Ruby repositories separately. Check their source
# links before building any simulator, even on a checkout without CIRCT.
if $PROGRAM_NAME == __FILE__
  abort 'Usage: ruby web/tools/widget_probes.rb --check | --write' unless [%w[--check], %w[--write]].include?(ARGV)
  path = File.expand_path('../widgets/models/probes.json', __dir__)
  probes = WidgetProbes.generate
  if ARGV.first == '--write'
    File.write(path, probes)
  elsif !File.file?(path) || File.read(path) != probes
    abort 'Stale widget source links. Run ruby web/tools/widget_probes.rb --write from the workspace.'
  end
end
