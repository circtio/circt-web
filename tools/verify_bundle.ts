// Verify model IDs, startup inputs, workers and binaries against this web checkout.
// The desktop package only needs the exit status and the validated dist/ tree.
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { webRoot as webDir } from "./paths";
import { GENERATED_RUNNER_PRESETS } from "../app/components/runner/config/generated_presets";
import {
  hasBundledAo486, hasBundledSparc64, hasBundledProcessors, hasBundledPipeline, hasBundledTerminal, hasBundledEntry,
  hasBundledVerilator, hasBundledSimulators, hasBundledPlan, hasBundledCheckpoints, hasBundledDefaults
} from "./bundled_simulators";

const distDir = resolve(webDir, "dist");
// Use the checked-in stamp. The copy in dist/ could itself be stale.
const { inputs, outputs } = JSON.parse(readFileSync(resolve(webDir, "assets/pkg/.web_build_stamp"), "utf8"));

const requiredDistPaths = [
  "index.html",
  "coi-serviceworker.js",
  "assets",
  "assets/pkg/mirb_worker.js",
  "assets/pkg/ghostty-web.js",
  "assets/pkg/ghostty-vt.wasm",
  "assets/pkg/__vite-browser-external-2447137e.js",
  "assets/fixtures/riscv/software/bin/linux_bootstrap.bin",
];

const hasRequiredDist = (): boolean => {
  const missing = requiredDistPaths.filter(path => !existsSync(resolve(distDir, path)));
  if (missing.length) {
    console.warn(`[verify:bundle] Missing files in dist/: ${missing.join(", ")}`);
    return false;
  }
  if (!hasBundledTerminal(webDir, distDir, process.argv.includes("--desktop"))) {
    console.warn("[verify:bundle] Missing or stale terminal. Run bundle exec rake web:mruby before bundling.");
    return false;
  }
  if (!hasBundledVerilator(webDir, resolve(distDir, "assets/pkg"), inputs)) {
    console.warn("[verify:bundle] A simulator or the build stamp differs from tools/verilator.version");
    return false;
  }
  if (!hasBundledAo486(webDir, distDir)) {
    console.warn("[verify:bundle] Missing or stale AO486 board, hierarchy, licenses or boot files");
    return false;
  }
  if (!hasBundledSparc64(webDir, distDir)) {
    console.warn("[verify:bundle] Missing or stale SPARC64 CPU, hierarchy, license or corresponding source");
    return false;
  }
  if (!hasBundledProcessors(webDir, distDir)) {
    console.warn("[verify:bundle] Missing or stale T1, T2, A2O, BOOM or NVDLA model, workload, source or notices");
    return false;
  }
  if (!hasBundledPipeline(webDir, distDir)) {
    console.warn("[verify:bundle] Missing or stale RV32 pipeline, UART guest or schematics");
    return false;
  }
  for (const preset of Object.values(GENERATED_RUNNER_PRESETS)) {
    if (!hasBundledDefaults(webDir, distDir, preset)) {
      console.warn(`[verify:bundle] Missing or stale startup files for ${preset.id}`);
      return false;
    }
    if (!hasBundledPlan(distDir, preset, inputs, outputs)) {
      console.warn(`[verify:bundle] Missing or stale hardware model for ${preset.id}`);
      return false;
    }
  }
  if (!hasBundledCheckpoints(webDir, distDir, GENERATED_RUNNER_PRESETS.gameboy.simIrPath)) {
    console.warn("[verify:bundle] Invalid Game Boy checkpoint set");
    return false;
  }
  return hasBundledEntry(distDir) && hasBundledSimulators(resolve(distDir, "assets/pkg"), outputs);
};

if (!hasRequiredDist()) {
  console.error("[verify:bundle] Incomplete or stale web/dist/. Run bundle exec rake web:check from the workspace root.");
  process.exit(1);
}
