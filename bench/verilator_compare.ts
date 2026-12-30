// bun run bench:verilator /path/to/previous [--boot] [board ...]
// Supply the previous WASM files and pop.verilator.checkpoints in one directory.
import { chromium } from 'playwright';
import { resolve } from 'node:path';
import { createStaticServer, serverBaseUrl } from '../test/integration/browser_test_harness';
import { webRoot } from '../tools/paths';
import type { Board } from './verilator_guest';

const [baseline, ...args] = process.argv.slice(2);
if (!baseline) throw Error('Specify the directory of previous binaries and Game Boy checkpoints');
const ids = args.filter(id => id !== '--boot');
if (!ids.length) ids.push('apple2', 'riscv', 'riscv_linux', 'gameboy', 'sparc64', 'ao486_cpu', 'ao486');
const script = await Bun.build({ entrypoints: [resolve(import.meta.dir, 'verilator_guest.ts')],
  target: 'browser', format: 'iife', minify: true });
if (!script.success) throw new AggregateError(script.logs, 'Could not build benchmark');
const server = await createStaticServer(webRoot, { distOnly: true,
  override: path => path === '/bench.html' ? { status: 200, body: '<!doctype html><title>Verilator</title>' } : undefined });
try {
  const browser = await chromium.launch({ headless: true });
  try {
    for (const id of ids) {
      const page = await browser.newPage();
      await page.route('**/previous/*', route => {
        const name = new URL(route.request().url()).pathname.split('/').pop()!;
        return /^[a-z0-9_]+\.wasm$|^pop\.verilator\.checkpoints$/.test(name)
          ? route.fulfill({ path: resolve(baseline, name) }) : route.abort();
      });
      // The CPU-only RTC samples Date.now() on mount. Hold its input fixed
      // while performance.now() continues to measure actual elapsed time.
      await page.clock.setFixedTime(new Date('2026-12-30T00:00:00Z'));
      await page.goto(serverBaseUrl(server) + '/bench.html');
      await page.addScriptTag({ content: await script.outputs[0].text() });
      const rows = await page.evaluate(async ({ id, boot }) =>
        window.compareVerilator(id, 4, boot), { id: id as Board, boot: args.includes('--boot') });
      console.log(JSON.stringify({ id, chromium: browser.version(), rows }));
      await page.close();
    }
  } finally {
    await browser.close();
  }
} finally {
  server.close();
}
