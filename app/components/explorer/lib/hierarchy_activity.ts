import { systemComponents } from '../../ao486/system_activity';
import { pin, type Pins } from '../../overview/lib/activity';
import { EventHistory } from '../../overview/lib/history';
import type { ComponentModel, ComponentSignal } from './types';

// A board adapter can export observations that are not HDL ports, such
// as a split 48-bit PC or a handshake counter. Associate each one with
// its actual owner. Never infer a wire value from an aggregate counter.
type Connect = (path: string, names: string, mask?: number, ownsChange?: () => boolean) => void;

function boardProbes(runner: string, sim: Pins, connect: Connect) {
  switch (runner) {
    case 'sparc64':
      for (let core = 0; core < 2; core++) {
        const path = 'sparc_' + core;
        const pc = ['pc_lo', 'pc_hi', 'execute_pc_lo', 'execute_pc_hi', 'execute_valid', 'completion']
          .map(field => 'core' + core + '_' + field).join(' ');
        connect(path, pc);
        connect(path + '.ifu', pc);
      }
      connect('os2wb_inst', 'wb_count wb_addr_lo wb_addr_hi wb_data_lo wb_data_hi');
      break;
    case 'sparc_t1': {
      // Cold boot progresses in physical pad events before the first
      // monitored clock. It is a package observation, not core activity.
      connect('top', 'pad_events ready retired dram_reads stores checked');
      const lastStrand = pin(sim, 'last_strand');
      for (let core = 0; core < 8; core++) {
        // Each group of four strands belongs to exactly one SPARC.
        connect('sparc' + core, 'started arrived left faults store1 store2 store3 store4 good', 15 << (4 * core));
        // One batch can contain several writebacks. Only the most recent
        // strand is reported. Advance the baseline on all eight cores,
        // and mark only the one for which we have a real observation.
        connect('sparc' + core, 'retired', -1, () => (lastStrand() ?? -1) >>> 2 === core);
      }
      break;
    }
    case 'sparc_t2':
      connect('spc', 'running pick picked dual_picks pick0 pick1 pick2 pick3 pick4 pick5 pick6 pick7');
      connect('spc.pku', 'pick dual_picks pick0 pick1 pick2 pick3 pick4 pick5 pick6 pick7');
      connect('top', 'requests wb_address wb_write stores');
      break;
    case 'a2o':
      connect('c0', 'pc completions completion_mask itag multiplies');
      connect('n0', 'requests wb_address wb_write wb_data');
      break;
    case 'boom':
      connect('core', 'commits recoveries instruction rob_head mispredict');
      connect('core.rob', 'commits rob_head instruction');
      connect('tlMasterXbar', 'requests tl_address tl_opcode');
      break;
    case 'nvdla':
      connect('u_partition_o', 'csb_writes last_csb reads writes last_read last_write layers_done irq');
      connect('u_partition_o.u_NV_NVDLA_csb_master', 'csb_writes last_csb');
      connect('u_partition_o.u_NV_NVDLA_mcif', 'reads writes last_read last_write');
      // The host acknowledges intermediate interrupts between batches.
      connect('u_partition_o.u_NV_NVDLA_glb', 'layers_done irq');
      // Both workloads validate AXI client IDs before counting transfers.
      // Reads are CDMA data/weights (8/9), writes are SDP outputs (1).
      connect('u_partition_c', 'reads');
      connect('u_partition_c.u_NV_NVDLA_cdma', 'reads');
      connect('u_partition_p', 'writes');
      connect('u_partition_p.u_NV_NVDLA_sdp', 'writes');
      break;
    case 'ao486':
      for (const component of systemComponents) connect(component.path, component.counters.join(' '));
      connect('ao486.pipeline_inst', 'cpu_writebacks trace_wr_eip');
      connect('ao486.pipeline_inst.write_inst', 'cpu_writebacks trace_wr_eip');
      connect('ao486.memory_inst', 'avm_address avm_read avm_write avm_readdatavalid');
      break;
    case 'ao486_cpu':
      connect('pipeline_inst', 'trace_wr_eip trace_retired trace_rd_eip trace_exe_eip');
      connect('pipeline_inst.fetch_inst', 'trace_prefetch_eip trace_fetch_valid trace_fetch_accept_length');
      connect('pipeline_inst.decode_inst', 'trace_dec_acceptable');
      connect('pipeline_inst.read_inst', 'trace_rd_eip');
      connect('pipeline_inst.execute_inst', 'trace_exe_eip');
      connect('pipeline_inst.write_inst', 'trace_wr_eip trace_wr_finished');
      connect('memory_inst', 'avm_address avm_read avm_write avm_readdatavalid');
      connect('exception_inst', 'trace_exc_eip trace_exc_vector');
      connect('global_regs_inst', 'trace_arch_eax trace_arch_ebx trace_arch_ecx trace_arch_edx trace_arch_esp');
      break;
    case 'gameboy':
      connect('gb_core', 'debug_pc ext_bus_addr lcd_data_gb audio_l');
      connect('gb_core.cpu', 'debug_pc');
      connect('gb_core.video_unit', 'lcd_data_gb lcd_ce');
      connect('gb_core.audio_unit', 'audio_l audio_r');
      break;
  }
}

class BlockHistory extends EventHistory {
  private lastChange = -Infinity;
  private readonly probes: { read: () => number | null; previous: number | null; mask: number; ownsChange?: () => boolean }[] = [];
  readonly names: string[] = [];

  addPin(name: string, read: () => number | null, mask: number, ownsChange?: () => boolean) {
    if (this.names.includes(name)) return;
    this.names.push(name);
    this.probes.push({ read, previous: null, mask, ownsChange });
  }

  observe(now: number) {
    let changed = false;
    for (const probe of this.probes) {
      const raw = probe.read();
      const value = raw == null ? null : raw & probe.mask;
      if (probe.previous != null && value != null && probe.previous !== value &&
          (!probe.ownsChange || probe.ownsChange())) changed = true;
      probe.previous = value;
    }
    this.add(Number(changed), now);
    if (changed) this.lastChange = now;
  }

  active(now: number) { return now - this.lastChange < 400; }
  lastValue(name: string) { return this.probes[this.names.indexOf(name)]?.previous; }
  path() { return super.path(6); }
}

// The worker already sends one coherent set of pins per accepted batch.
// Resolve their indices once. No I/O, trace capture or per-clock callbacks.
export class HierarchyActivity {
  private readonly histories = new Map<string, BlockHistory>();
  private model?: ComponentModel;
  readonly active = new Set<string>();
  revision = 0;

  constructor(private runner: string, private sim: Pins) {
    this.connectBoard();
  }

  private connectBoard() {
    boardProbes(this.runner, this.sim, (path, names, mask, ownsChange) => {
      for (const name of names.split(' ')) this.connect(path, name, mask, ownsChange);
    });
  }

  private connect(path: string, name: string, mask = -1, ownsChange?: () => boolean) {
    const read = pin(this.sim, name);
    if (read() == null) return;
    let history = this.histories.get(path);
    if (!history) this.histories.set(path, history = new BlockHistory());
    history.addPin(name, read, mask, ownsChange);
  }

  private bind(model: ComponentModel) {
    // An initial lazy bind should preserve samples already taken from
    // the board. A replacement hierarchy must not inherit old paths.
    if (this.model) {
      this.histories.clear();
      this.active.clear();
      this.revision++;
      this.connectBoard();
    }
    this.model = model;
    // Large generated chips expose only the board probes above. Avoid
    // scanning tens of thousands of unsampled internal declarations.
    if (['sparc64', 'sparc_t1', 'sparc_t2', 'boom', 'a2o', 'nvdla', 'ao486'].includes(this.runner)) return;
    const control = /(?:^|_)(?:clk|clock|rst|reset)(?:_|$)/i;
    const rank = (s: ComponentSignal) => (s.direction?.startsWith('out') ? 100 : s.kind === 'regs' ? 50 : 0) + s.width;
    for (const node of model.nodes.values()) {
      if (node.kind === 'signal-group') continue;
      const candidates = node.signals.filter(s => s.liveName && s.width > 0 && s.width <= 32 &&
        !control.test(s.name) && !control.test(s.liveName) &&
        // Bare names in legacy hierarchies can match unrelated root ports.
        (!node.parentId || Array.isArray(node.rawRef?.connections) ||
          s.liveName.startsWith(node.pathTokens.join('__') + '__')));
      // Prefer outputs and state. Bound the work even for flat CPU cores.
      candidates.sort((a, b) => rank(b) - rank(a));
      for (const signal of candidates) {
        if ((this.get(node.path)?.names.length || 0) >= 12) break;
        this.connect(node.path, signal.liveName!);
      }
    }
  }

  sample(model: ComponentModel | null, now: number) {
    if (model && model !== this.model) this.bind(model);
    for (const [path, history] of this.histories) {
      history.observe(now);
      if (history.active(now)) {
        if (!this.active.has(path)) { this.active.add(path); this.revision++; }
      } else if (this.active.delete(path)) this.revision++;
    }
  }

  get(path: string) { return this.histories.get(path); }

  // The final 128 drain clocks can outlast the six-second charts. Keep
  // the live strand masks readable without treating held bits as events.
  progress(path: string) {
    if (this.runner !== 'sparc_t1' || !/^sparc[0-7]$/.test(path)) return;
    const history = this.get(path);
    if (!history) return;
    for (const [pin, label] of [['good', 'passed'], ['left', 'released'], ['arrived', 'arrived'], ['started', 'started']]) {
      let mask = history.lastValue(pin);
      if (!mask) continue;
      let count = 0;
      // The probe already restricts each word to the owning four strands.
      while (mask) { mask &= mask - 1; count++; }
      return count + '/4 ' + label;
    }
  }
}
