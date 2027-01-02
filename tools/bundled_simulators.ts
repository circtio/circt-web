import { createHash } from "node:crypto";
import { existsSync, readFileSync, statSync } from "node:fs";
import { basename, resolve } from "node:path";
import { pipelinePreset } from "../app/components/rv32_pipeline/preset";
import { sparcPreset } from "../app/components/sparc64/preset";
import { processorIds, type Processor } from "../app/components/processors/experiments";
import { processorModels } from "../app/components/processors/bindings";
import { isHistorical } from "../app/components/processors/history";
import { historicalPanels } from "../app/components/processors/historical_models";
import { ao486CpuPreset, ao486Preset } from "../app/components/ao486/preset";
import { mediaPath } from "../app/components/ao486/media";
import { loadMedia } from "./ao486/media";
import { selectCheckpoint } from "../app/components/gameboy/lib/checkpoints";
import { validatePlan, verifyDigest, type SimulatorBinding } from "../app/components/sim/runtime/execution_plan";
import { GENERATED_RUNNER_PRESETS } from "../app/components/runner/config/generated_presets";

function nonEmptyFile(path: string): boolean {
  const stat = statSync(path, { throwIfNoEntry: false });
  return stat !== undefined && stat.isFile() && stat.size > 0;
}

// Without web:generate the fixed boards and RV32 pipeline still ship.
// Never advertise a generated project based on a stale copy in dist/.
export function missingProjects(web: string) {
  return Object.values(GENERATED_RUNNER_PRESETS)
    .filter(p => !nonEmptyFile(resolve(web, p.simIrPath)) || !nonEmptyFile(resolve(web, p.explorerIrPath)))
    .map(p => p.id);
}

// Select built-in examples only where a board lacks default media. Always
// inspect the source tree so an old copy in dist cannot change the decision.
export function mediaFallbacks(web: string): string[] {
  const { apple2, mos6502, gameboy } = GENERATED_RUNNER_PRESETS;
  const required = {
    mos6502: [mos6502.defaultBin.path],
    apple2: [apple2.defaultBin.path, apple2.romPath],
    gameboy: [gameboy.defaultBin.path, gameboy.io.rom.path]
  };
  return Object.entries(required)
    .filter(([, files]) => files.some(file => !nonEmptyFile(resolve(web, file))))
    .map(([id]) => id);
}

// The web-only build can omit the optional Ruby terminal entirely. Desktop
// ships it, and both targets must reject stale or partial terminal bundles.
export function hasBundledTerminal(web: string, dist: string, required: boolean): boolean {
  const files = ["mruby.js", "mruby.wasm", "mirb.js", "mirb.wasm", "mruby.version.json"]
    .map(name => [resolve(web, "assets/pkg", name), resolve(dist, "assets/pkg", name)]);
  if (!required && files.every(pair => pair.every(path => !existsSync(path)))) return true;
  try {
    if (!files.every(([source, bundled]) => nonEmptyFile(source) && nonEmptyFile(bundled) &&
      readFileSync(source).equals(readFileSync(bundled)))) return false;
    const { embedded } = JSON.parse(readFileSync(resolve(dist, "assets/pkg/mruby.version.json"), "utf8"));
    const gems = ["circt", "circt-dsl", "circt-sim-ruby", "circt-support"];
    const paths = ["/circt.rb", "/rhdl.rb", "/circt/dsl.rb", "/circt/sim/ruby.rb", "/rhdl/sim.rb", "/circt/support.rb"];
    return Array.isArray(embedded.gems) && embedded.gems.length === gems.length &&
      gems.every(name => embedded.gems.includes(name)) && Array.isArray(embedded.files) &&
      paths.every(name => embedded.files.includes(name));
  } catch {
    return false;
  }
}

export function hasBundledEntry(dist: string): boolean {
  try {
    const html = readFileSync(resolve(dist, "index.html"), "utf8");
    const entries = [...html.matchAll(/<script type="module" src="\.\/(main\.[\w-]+\.m?js)"><\/script>/g)];
    return entries.length === 1 && nonEmptyFile(resolve(dist, entries[0][1]));
  } catch {
    return false;
  }
}

// Fixed boards have independent build recipes and digests.
// Check the compiler string retained from verilated_config.h in every model,
// including when a standalone web checkout has no compiler on PATH.
export function hasBundledVerilator(web: string, pkg: string, inputs: Record<string, string>): boolean {
  const release = readFileSync(resolve(web, "tools/verilator.version"), "utf8").trim();
  if (!/^\d+\.\d{3}$/.test(release) || inputs.verilator !== release) return false;
  const binaries = ["cpu_verilator", "mos6502_verilator", "apple2_verilator",
    "riscv_verilator", "riscv_pipeline_verilator", "gameboy_verilator",
    "sparc64_verilator", "ao486_verilator", "ao486_system", ...processorIds.map(id => id + "_verilator")];
  return binaries.every(name => {
    const binary = resolve(pkg, name + ".wasm");
    if (!nonEmptyFile(binary)) return false;
    const version = /(?:^|[^\d.])(\d+\.\d{3}) \d{4}-\d{2}-\d{2}\0/.exec(readFileSync(binary, "latin1"));
    return version?.[1] === release;
  });
}

// Panic and assertion locations can retain absolute source paths even in
// release binaries. Check the payload independently of its recorded hash.
export function hasLocalSourcePath(bytes: Buffer): boolean {
  return /\/(?:home|Users|workspace|tmp|private\/var\/folders)\/[^\0\r\n]{1,384}\.(?:rs|cpp|h|v)\b/.test(bytes.toString("latin1"));
}

export function hasBundledSimulators(pkg: string, outputs: Record<string, string>): boolean {
  const binaries = Object.entries(outputs);
  if (!binaries.length) return false;
  for (const name of ["simulation_worker.js", "gameboy_worker.js", "schematic_render_worker.js", "elk-worker.min.js"]) {
    if (!nonEmptyFile(resolve(pkg, name))) return false;
  }
  return binaries.every(([name, expected]) => {
    const file = resolve(pkg, name);
    if (!nonEmptyFile(file)) return false;
    const bytes = readFileSync(file);
    return !hasLocalSourcePath(bytes) && createHash("sha256").update(bytes).digest("hex") === expected;
  });
}

interface StartupFiles {
  id: string;
  romPath?: string;
  defaultBin?: { path: string };
  defaultDisk?: { path: string };
  defaultSrcmap?: { path: string };
  defaultAssets?: readonly { path: string }[];
}

export function hasBundledDefaults(web: string, dist: string, preset: StartupFiles): boolean {
  // web:generate permits a checkout without optional RISC-V software.
  // If present, the packaged copy must still match the generated file.
  function matches(path: string, optional = false) {
    const source = resolve(web, path);
    const bundled = resolve(dist, path);
    if (optional && !existsSync(source)) return !existsSync(bundled);
    return nonEmptyFile(source) && nonEmptyFile(bundled) &&
      readFileSync(source).equals(readFileSync(bundled));
  }

  if (preset.romPath && !matches(preset.romPath)) return false;
  if (preset.defaultBin && !matches(preset.defaultBin.path, preset.id === "riscv")) return false;
  const optional = [preset.defaultDisk, preset.defaultSrcmap, ...(preset.defaultAssets ?? [])];
  return optional.every(file => !file || matches(file.path, true));
}

interface Preset {
  simIrPath: string;
  simulators: Record<string, SimulatorBinding>;
}

function typedRuby(record: Record<string, unknown>): boolean {
  return record.frontend === "ruby" && record.construction === "circt.construction.v2" && record.lowering === "firrtl";
}

// Follow the generated presets. Two runners (RISC-V and RISC-V Linux) can
// share a model while shipping separate descriptors at different paths.
export function hasBundledPlan(
  dist: string, preset: Preset, inputs: Record<string, string>, outputs: Record<string, string>
): boolean {
  try {
    const path = preset.simIrPath.replace(/\.json$/, ".rhdp");
    const { rhdl_model: model } = JSON.parse(readFileSync(resolve(dist, preset.simIrPath), "utf8"));
    if (model?.path !== path || !typedRuby(model)) return false;
    const stamped = Object.entries(inputs).some(([key, hash]) =>
      key.startsWith("design/") && hash === model.sha256 &&
      inputs[`construction/${key.slice("design/".length)}`] === model.construction
    );
    if (!stamped) return false;

    const id = validatePlan(readFileSync(resolve(dist, path)), model);
    const bindings = Object.values(preset.simulators);
    return bindings.length > 0 && bindings.every(binding => {
      const name = basename(binding.path);
      return binding.model_id === id && binding.path === `./assets/pkg/${name}` && outputs[name] === binding.sha256;
    });
  } catch {
    return false;
  }
}

// Fixed HDL boards have their own pin directories and binaries outside
// the generated IR stamp.
function sameFiles(web: string, dist: string, paths: string[]) {
  return paths.every(file => {
    const source = resolve(web, file);
    return nonEmptyFile(source) && readFileSync(source).equals(readFileSync(resolve(dist, file)));
  });
}

function checkFixedBoard(web: string, dist: string, preset: typeof ao486Preset | typeof ao486CpuPreset | typeof sparcPreset) {
  const { id, simIrPath, explorerIrPath, simulators: { verilator } } = preset;
  verifyDigest(readFileSync(resolve(dist, verilator.path)), verilator.sha256, id);
  const pinFile = readFileSync(resolve(dist, simIrPath));
  const pins = JSON.parse(pinFile.toString());
  verifyDigest(new TextEncoder().encode(JSON.stringify(pins)), verilator.pins, id + " pins");
  const system = id === "ao486";
  const board = id === "ao486_cpu" ? "ao486" : id;
  const path = `assets/${board}/${system ? "system_" : ""}provenance.json`;
  const source = readFileSync(resolve(dist, path));
  verifyDigest(source, verilator.provenance, id + " provenance");
  verifyDigest(readFileSync(resolve(dist, explorerIrPath)), verilator.hierarchy, id + " hierarchy");
  const record = JSON.parse(source.toString());
  verifyDigest(pinFile, record.abi.ports, id + " generated pins");
  // A standalone checkout lacks the native runner sources. Its board
  // adapters and build recipes must still match the shipped WebAssembly.
  const inputs = system ? ["../verilator_hierarchy.py", "raised_cpu.rb", ...[
    "build.py", "metadata.py", "source.py", "rtl/prepare.py", "rtl/memories.sv", "board.hpp", "devices.hpp",
    "activity.hpp", "compat.cpp", "wasm.cpp", "pins.def", "probes.vlt"
  ].map(name => "system/" + name)] : ["adapter.cpp", "build.rb", id === "sparc64" ? "rebuild.sh" : "raised_cpu.rb"];
  for (const file of ["../verilator.version", ...inputs]) {
    verifyDigest(readFileSync(resolve(web, "tools", board, file)), record.abi.web[file], id + " " + file);
  }
  if (record.top !== pins.name || !sameFiles(web, dist, [path, explorerIrPath, simIrPath])) return false;
  if (!system) return typedRuby(record);

  // Only the peripherals come from the Quartus file list. Both boards
  // must name the same freshly lowered CPU and use the identical SV file.
  const cpu = JSON.parse(readFileSync(resolve(dist, "assets/ao486/provenance.json"), "utf8"));
  return record.abi.generated["ao486.sv"] === cpu.verilog &&
    ["top", "modules", "frontend", "construction", "lowering", "ruby", "firrtl", "mlir", "verilog"]
      .every(key => record.cpu[key] === cpu[key]);
}

export function hasBundledAo486(web: string, dist: string): boolean {
  try {
    if (!checkFixedBoard(web, dist, ao486Preset) || !checkFixedBoard(web, dist, ao486CpuPreset)) return false;
    verifyDigest(readFileSync(resolve(dist, "assets/ao486/system_source.tar.gz")),
      ao486Preset.simulators.verilator.source, "AO486 system source");
    const licenses = ["NOTICE", "GPL-2.0", "GPL-3.0", "LGPL-3.0", "Artistic-2.0", "Apache-2.0", "musl"];
    if (!sameFiles(web, dist, ["assets/ao486/LICENSE",
      ...licenses.map(name => `assets/ao486/system_licenses/${name}.txt`)])) return false;
    loadMedia(resolve(dist, mediaPath));
    return true;
  } catch {
    return false;
  }
}

export function hasBundledProcessors(web: string, dist: string): boolean {
  return processorIds.every(id => hasBundledProcessor(web, dist, id));
}

export function hasBundledProcessor(web: string, dist: string, id: Processor): boolean {
  try {
    const binding = processorModels[id];
    const base = "assets/processors/" + id + "/";
    const load = (name: string) => readFileSync(resolve(dist, base + name));
    const metadata = load("provenance.json");
    verifyDigest(metadata, binding.provenance, id + " provenance");
    const record = JSON.parse(metadata.toString());
    if (record.id !== id) return false;
    if (isHistorical(id)) {
      const info = historicalPanels[id];
      if (record.frontend !== info.frontend || record.lowering !== "verilator" ||
          record.panel !== info.panel || !/^[0-9a-f]{40}$/.test(record.revision) ||
          !record.checks || !Object.hasOwn(record.checks, "panel_fnv") ||
          !info.guest.every(name => record.guest[name])) return false;
      if (record.has_rom !== info.rom) return false;
      if (info.rom) verifyDigest(load("demo.bin"), record.rom, id + " demo program");
      if (info.video) verifyDigest(load("preview.png"), record.preview, id + " gallery frame");
    } else if (!typedRuby(record)) return false;
    const wasm = readFileSync(resolve(dist, binding.path));
    if (hasLocalSourcePath(wasm)) return false;
    verifyDigest(wasm, binding.sha256, id);
    verifyDigest(load("source.tar.gz"), binding.source, id + " corresponding source");
    verifyDigest(load("hierarchy.json"), binding.hierarchy, id + " hierarchy");
    const pins = JSON.parse(load("ports.json").toString());
    if (pins.name !== record.top) return false;
    verifyDigest(Buffer.from(JSON.stringify(pins)), binding.pins, id + " pins");
    for (const [name, hash] of Object.entries<string>({ ...record.web, ...record.packaging })) {
      verifyDigest(readFileSync(resolve(web, "tools/processors", name)), hash, id + " " + name);
    }
    for (const [name, hash] of Object.entries<string>(record.notices)) {
      verifyDigest(load(name), hash, id + " " + name);
    }
    for (const [name, hash] of Object.entries<string>(record.guest)) {
      if (isHistorical(id) || (name.endsWith(".s") && name !== "diag.s") || name === "layer.hpp" || name === "mnist.hpp") {
        verifyDigest(load(name + ".txt"), hash, id + " " + name);
      }
    }
    return sameFiles(web, dist, [binding.path, base + "provenance.json", base + "ports.json", base + "hierarchy.json",
      base + "source.tar.gz", ...Object.keys(record.notices).map(name => base + name),
      ...(isHistorical(id) ? [
        ...historicalPanels[id].guest.map(name => base + name + ".txt"),
        ...(record.has_rom ? [base + "demo.bin"] : []),
        ...(record.video ? [base + "preview.png"] : [])
      ] : [])]);
  } catch {
    return false;
  }
}

export function hasBundledSparc64(web: string, dist: string): boolean {
  try {
    const archive = readFileSync(resolve(dist, "assets/sparc64/source.tar.gz"));
    verifyDigest(archive, sparcPreset.simulators.verilator.source, "SPARC64 source");
    return checkFixedBoard(web, dist, sparcPreset) &&
      sameFiles(web, dist, ["assets/sparc64/COPYING", "assets/sparc64/NOTICE"]);
  } catch {
    return false;
  }
}

export function hasBundledPipeline(web: string, dist: string): boolean {
  try {
    const { simIrPath, explorerIrPath, schematicPath, sourceBundlePath, defaultBin, simulators } = pipelinePreset;
    const { rhdl_model: model } = JSON.parse(readFileSync(resolve(dist, simIrPath), "utf8"));
    if (model?.path !== simIrPath.replace(/\.json$/, ".rhdp") || !typedRuby(model)) return false;
    const id = validatePlan(readFileSync(resolve(dist, model.path)), model);
    for (const [name, binding] of Object.entries(simulators)) {
      if (binding.model_id !== id) return false;
      verifyDigest(readFileSync(resolve(dist, binding.path)), binding.sha256, "RV32 pipeline " + name);
    }
    return sameFiles(web, dist, [simIrPath, explorerIrPath, schematicPath, sourceBundlePath, defaultBin.path]);
  } catch {
    return false;
  }
}

export function hasBundledCheckpoints(web: string, dist: string, metadata: string): boolean {
  const roms = "assets/fixtures/gameboy/roms";
  try {
    const ir = readFileSync(resolve(dist, metadata), "utf8");
    const boot = readFileSync(resolve(dist, roms, "dmg_boot.bin"));
    const cartridge = readFileSync(resolve(dist, roms, "pop.gb"));
    if (!boot.equals(readFileSync(resolve(web, roms, "dmg_boot.bin"))) ||
        !cartridge.equals(readFileSync(resolve(web, roms, "pop.gb")))) return false;
    for (const file of ["pop.checkpoints", "pop.arcilator.checkpoints", "pop.verilator.checkpoints"]) {
      const bytes = readFileSync(resolve(dist, roms, file));
      // The three layouts share a cartridge and model. Check the exact
      // backend file as well as its hardware and ROM identities.
      if (!bytes.equals(readFileSync(resolve(web, roms, file)))) return false;
      selectCheckpoint(ir, boot, cartridge, bytes, "menu");
    }
    return true;
  } catch {
    return false;
  }
}
