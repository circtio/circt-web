import { existsSync } from 'node:fs';

// Standalone checkouts ship the AO486, W1 and RV32 pipeline models. The
// workspace generates the other models, hierarchy and source files. A full
// production run must fail on missing assets, as must a missing tracked file.
export function missingWorkspaceAsset(path: string) {
  const file = path.replace(/^\.\//, '');
  return process.env.RHDL_TEST_DIST_ONLY !== '1' && file.startsWith('assets/fixtures/') &&
    !existsSync(new URL('../../' + file, import.meta.url));
}
