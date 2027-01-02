import { pipelinePreset } from '../../rv32_pipeline/preset';
import { archiveRoute } from '../../archive/routes';
import { processorId, processorIds, isProcessor } from '../../processors/experiments';
import { processorPresets } from '../../processors/preset';
import { sparcPreset } from '../../sparc64/preset';
import { ao486RunnerId, selectAo486Preset } from '../../ao486/preset';
import { views } from '../../overview/lib/catalog';
import {
  GENERATED_RUNNER_PRESETS,
  GENERATED_RUNNER_ORDER,
  GENERATED_DEFAULT_RUNNER_ID
} from './generated_presets';

function asString(value: Unsafe, fallback = '') {
  if (typeof value === 'string' && value.trim().length > 0) {
    return value.trim();
  }
  return fallback;
}

function uniqueTokens(values: Unsafe[] = []) {
  const seen = new Set();
  const out = [];
  for (const value of values) {
    const token = asString(value, '');
    if (!token || seen.has(token)) {
      continue;
    }
    seen.add(token);
    out.push(token);
  }
  return out;
}

function samplePathForPreset(preset: Unsafe = null) {
  if (!preset || typeof preset !== 'object') {
    return '';
  }
  // Compiled-only boards have a pin directory, not an interpreter sample.
  if (preset.simulators && !preset.simulators.interpreter) return '';
  if (preset.usesManualIr) {
    return asString(preset.samplePath, '');
  }
  return asString(preset.simIrPath, '');
}

declare const __CIRCT_MISSING_PROJECTS__: readonly string[];
const missing = new Set<string>(typeof __CIRCT_MISSING_PROJECTS__ === 'undefined' ? [] : __CIRCT_MISSING_PROJECTS__);

const GENERIC_PRESET = Object.freeze({
  id: 'generic',
  preferredBackend: 'interpreter',
  label: 'Custom design',
  sampleLabel: missing.has('cpu') ? pipelinePreset.label : 'CPU8',
  samplePath: missing.has('cpu') ? pipelinePreset.simIrPath : './assets/fixtures/cpu/ir/cpu_lib_hdl.json',
  preferredTab: 'ioTab',
  enableApple2Ui: false,
  usesManualIr: true
});

const search = globalThis.location?.search ?? '';
const mergedPresets: Record<string, Unsafe> = {
  generic: GENERIC_PRESET,
  ao486: selectAo486Preset(search, 'ao486'),
  ao486_cpu: selectAo486Preset(search, 'ao486_cpu'),
  sparc64: sparcPreset,
  ...processorPresets(search),
  riscv_pipeline: pipelinePreset,
  ...(GENERATED_RUNNER_PRESETS && typeof GENERATED_RUNNER_PRESETS === 'object' ? GENERATED_RUNNER_PRESETS : {})
};

const generatedOrder = Array.isArray(GENERATED_RUNNER_ORDER)
  ? GENERATED_RUNNER_ORDER
  : Object.keys(mergedPresets);

export const RUNNER_ORDER = Object.freeze(
  uniqueTokens(['generic', ...generatedOrder, 'ao486', 'ao486_cpu', 'sparc64', ...processorIds, 'riscv_pipeline'])
    .filter(id => mergedPresets[id] && !missing.has(id))
);

const normalizedPresets: Record<string, Unsafe> = {};
for (const id of RUNNER_ORDER) {
  const preset = mergedPresets[id] || {};
  normalizedPresets[id] = {
    ...preset,
    id
  };
}

export const RUNNER_PRESETS = Object.freeze(normalizedPresets);

export const DEFAULT_RUNNER_PRESET_ID = RUNNER_ORDER.includes(GENERATED_DEFAULT_RUNNER_ID)
  ? GENERATED_DEFAULT_RUNNER_ID
  : (RUNNER_ORDER.includes('apple2') ? 'apple2' : 'riscv_pipeline');

// Direct links can only name a built-in board present in this build.
// Never treat arbitrary URL input as a cartridge, WASM module or IR path.
export function startupRunnerId(search: string, fallback: string, hash = ''): string {
  const params = new URLSearchParams(search);
  // Boot an archive deep link directly, without also fetching the default
  // computer. An explicit runner is the project the user can return to.
  if (!params.has('runner') && hash) {
    const archive = archiveRoute(hash);
    if (archive && RUNNER_ORDER.includes(archive)) return archive;
  }
  const requested = ao486RunnerId(params) ?? processorId(params.get('runner')) ?? params.get('runner');
  if (isProcessor(requested) && RUNNER_ORDER.includes(requested)) return requested;
  if (requested === 'generic' && Object.hasOwn(views, params.get('view') ?? '')) return 'generic';
  return requested && RUNNER_ORDER.includes(requested) &&
    ['cpu', 'apple2', 'mos6502', 'riscv', 'riscv_linux', 'gameboy', 'ao486', 'ao486_cpu', 'sparc64', 'riscv_pipeline'].includes(requested)
    ? requested
    : fallback;
}

export const RUNNER_SELECT_OPTIONS = Object.freeze(
  RUNNER_ORDER.map((id) => ({
    value: id,
    label: asString(RUNNER_PRESETS[id]?.label, id)
  }))
);

export const SAMPLE_SELECT_OPTIONS = (() => {
  const options = [];
  const seenPaths = new Set();

  for (const id of RUNNER_ORDER) {
    const preset = RUNNER_PRESETS[id];
    const path = samplePathForPreset(preset);
    if (!path || seenPaths.has(path)) {
      continue;
    }
    seenPaths.add(path);
    options.push({
      value: path,
      label: asString(preset?.sampleLabel, asString(preset?.label, path))
    });
  }

  return Object.freeze(options);
})();

export const DEFAULT_SAMPLE_PATH = asString(
  SAMPLE_SELECT_OPTIONS[0]?.value,
  GENERIC_PRESET.samplePath
);
