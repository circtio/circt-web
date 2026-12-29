import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { access, readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { join } from 'node:path';
import type { Page } from 'playwright';
import { demos } from '../../widgets/protocol';
import { resolveWebRoot, serverBaseUrl, startBrowserTest } from './browser_test_harness';

// The production embed build with Game Boy media is a separate CI target.
const options = { skip: process.env.RHDL_TEST_WIDGETS !== '1', timeout: 90_000 };

async function session(t: TestContext, config: Parameters<typeof startBrowserTest>[1] = {}) {
  await access(join(resolveWebRoot(import.meta.url), 'dist/embed/v1/index.html'));
  const env = await startBrowserTest(t, config);
  assert.ok(env, 'The widget suite requires Playwright and Chromium');
  const page = await env.browser.newPage({ viewport: { width: 780, height: 960 } });
  page.setDefaultTimeout(10_000);
  const errors: string[] = [];
  page.on('pageerror', e => errors.push(e.message));
  t.after(() => assert.deepEqual(errors, []));
  return { page, browser: env.browser, base: env.baseUrl + '/embed/v1' };
}

async function loaded(page: Page) {
  await page.locator('#widget[aria-busy=false]').waitFor();
  assert.equal(await page.getByRole('alert').count(), 0, await page.locator('#widget').innerText());
}

test('the original production widgets run real inputs and fit a narrow frame', options, async t => {
  const { page, base } = await session(t);
  const action = (name: string) => page.locator(`[data-action="${name}"]`).click();
  const pin = (name: string, value: string) => page.waitForFunction(
    ([name, value]) => document.querySelector(`[data-pin="${name}"]`)?.textContent === value,
    [name, value]);
  async function open(demo: string) {
    await page.goto(base + '/index.html?demo=' + demo);
    await loaded(page);
    assert.equal(page.workers().length, 1, demo);
    const name = await page.getByRole('heading', { level: 1 }).innerText();
    assert.equal(await page.title(), name + ' · CIRCT');
    for (const width of [300, 780]) {
      await page.setViewportSize({ width, height: 960 });
      const overflow = await page.locator('article').evaluate(article =>
        Math.max(document.documentElement.scrollWidth - innerWidth, article.scrollWidth - article.clientWidth));
      assert.ok(overflow <= 1, `${demo} overflows ${width}px by ${overflow}px`);
    }
  }

  await open('adder');
  await page.locator('button[data-pin=b]').click();
  await pin('sum', '1');
  await pin('cout', '1');
  await action('truth');
  const rows = await page.locator('tbody tr').evaluateAll(rows =>
    rows.map(row => Array.from(row.children, td => td.textContent).join('')));
  assert.deepEqual(rows, ['00000', '00110', '01010', '01101', '10010', '10101', '11001', '11111']);
  await page.locator('tbody button').first().click();
  await page.locator('tbody tr:first-child[data-selected]').waitFor();
  await action('truth');
  await pin('sum', '0');
  await pin('cout', '0');

  await open('gates');
  await page.locator('[data-gate-choice=not]').click();
  assert.equal(await page.locator('tbody tr').count(), 2);
  await page.locator('button[data-pin=a]').click();
  await pin('not_out', '1');

  await open('counter');
  await action('reset');
  await pin('count', '0');
  await action('step');
  await pin('count', '1');

  await open('cpu');
  for (let i = 0; i < 6; i++) await action('step');
  await page.locator('[data-action=step]:disabled').waitFor();
  await pin('result', '8');
  assert.equal(await page.locator('[data-register=ACC]').innerText(), '$08');

  await open('apple2');
  await pin('addr', '$0427');
  await action('step');
  await pin('addr', '$0428');
  await pin('line', 'Line 9 · Column 1');
  await page.locator('canvas').press('a');
  await pin('byte', '$C1');

  await open('mos6502');
  await action('step');
  await pin('addr', '$12FF');
  await pin('data', '$56');
  await action('step');
  await pin('addr', '$1200');
  await pin('data', '$78');
  await action('step');
  await pin('pc', '$7856');
  const high = page.locator('input[data-control=m1200]');
  await high.fill('3F');
  await high.press('Enter');
  await pin('pc', '$3F56');
  await page.getByRole('button', { name: '$12FE', exact: true }).click();
  await pin('pc', '$5634');

  await open('riscv');
  await pin('pc', '8000000c');
  await action('step');
  await pin('pc', '80000014');
  await page.getByRole('slider').press('End');
  await pin('uart', 'Y');
  await page.getByRole('button', { name: 'Unsigned' }).click();
  await pin('uart', 'N');

  await open('gameboy');
  assert.equal(await page.locator('.dpad button svg[aria-hidden=true]').count(), 4);
  const lcd = page.locator('canvas');
  assert.ok(await lcd.evaluate((c: HTMLCanvasElement) => {
    const pixels = c.getContext('2d')!.getImageData(0, 0, c.width, c.height);
    return c.width === 160 && c.height === 144 && new Set(new Uint32Array(pixels.data.buffer)).size > 1;
  }));
  const frame = Number(await page.locator('[data-pin=frame]').innerText());
  await action('step');
  await pin('frame', String(frame + 1));
  await lcd.focus();
  await page.keyboard.down('ArrowRight');
  await page.locator('canvas[data-buttons="1"]').waitFor();
  await page.keyboard.up('ArrowRight');
  await page.locator('canvas[data-buttons="0"]').waitFor();
  await page.locator('[data-key=a]').hover();
  await page.mouse.down();
  await page.locator('canvas[data-buttons="16"]').waitFor();
  await page.mouse.up();
  await page.locator('canvas[data-buttons="0"]').waitFor();
  await page.getByRole('button', { name: 'Pause' }).click();
});

async function article(t: TestContext, page: Page, base: string, html: string) {
  // The test harness defaults to same-origin assets. A publisher makes its
  // ES module public, while Wasm and the worker stay on the frame's origin.
  await page.route(base + '/embed.js', async route => route.fulfill({
    response: await route.fetch(), contentType: 'text/javascript',
    headers: { 'access-control-allow-origin': '*' }
  }));
  const host = createServer((_req, res) => {
    res.setHeader('Content-Type', 'text/html');
    res.end(html);
  });
  await new Promise<void>(resolve => host.listen(0, '127.0.0.1', resolve));
  t.after(() => { host.close(); });
  await page.goto(serverBaseUrl(host));
}

test('copied iframes fit the circuit and its controls without a host script', options, async t => {
  const { page, browser, base } = await session(t);
  const host = await browser.newPage();
  await article(t, host, base, '<!doctype html><body style="margin:0">');
  for (const demo of demos) {
    await page.goto(base + '/index.html?demo=' + demo);
    await loaded(page);
    await page.locator('[data-action=embed]').click();
    const dialog = page.getByRole('dialog');
    await dialog.getByText('iframe', { exact: true }).click();
    const snippet = await dialog.locator('textarea').inputValue();
    await host.evaluate(html => { document.body.innerHTML = html; }, snippet);
    const frame = host.frameLocator('iframe');
    await frame.locator('#widget[aria-busy=false] article').waitFor();
    // Check the widest diagram as well as stacked readouts on narrow screens.
    for (const width of [940, 570, 534, 470, 300]) {
      await host.setViewportSize({ width, height: 960 });
      const overflow = await frame.locator('html').evaluate(async root => {
        await document.fonts.ready;
        await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        return Math.max(root.scrollHeight - root.clientHeight, root.scrollWidth - root.clientWidth);
      });
      assert.ok(overflow <= 1, `${demo} iframe overflows at ${width}px by ${overflow}px`);
    }
  }
});

test('a cross-origin article controls the frame, pauses it offscreen and tears it down', options, async t => {
  const { page, base } = await session(t);
  await article(t, page, base, `
    <button id="write">Write a letter</button><output></output>
    <circt-widget demo="apple2"></circt-widget><div style="height:200vh"></div>
    <script type="module">
      import '${base}/embed.js';
      const widget = document.querySelector('circt-widget');
      const status = document.querySelector('output');
      widget.addEventListener('sample', ({detail: {pins, ticks, running}}) => {
        status.value = pins.addr + '/' + pins.byte;
        status.dataset.ticks = ticks;
        status.dataset.running = running;
      });
      widget.control('address', 1024);
      document.querySelector('#write').onclick = () => widget.control('byte', 193);
    </script>`);
  const status = page.locator('output');
  const frame = page.frameLocator('iframe');
  await status.filter({ hasText: '1024/170' }).waitFor();
  await page.locator('#write').click();
  await status.filter({ hasText: '1024/193' }).waitFor();
  await frame.locator('[data-pin=byte]').filter({ hasText: '$C1' }).waitFor();

  // Both endpoints must reject a different origin even for the expected
  // WindowProxy. A real step confirms that the address did not change.
  await page.locator('iframe').evaluate((iframe: HTMLIFrameElement) => {
    window.dispatchEvent(new MessageEvent('message', {
      source: iframe.contentWindow, origin: location.origin,
      data: { type: 'circt:sample', pins: { addr: 1500, byte: 42 } }
    }));
  });
  assert.equal(await status.innerText(), '1024/193');
  await frame.locator('main').evaluate(() => window.dispatchEvent(new MessageEvent('message', {
    source: parent, origin: location.origin,
    data: { type: 'circt:command', name: 'address', value: 1500 }
  })));
  const widget = page.locator('circt-widget');
  const command = (name: string) => widget.evaluate((el, name) =>
    (el as HTMLElement & { action(s: string): void }).action(name), name);
  await command('step');
  await status.filter({ hasText: '1025/193' }).waitFor();
  await command('run');
  await page.locator('output[data-running=true]').waitFor();
  await page.evaluate(() => scrollTo(0, document.body.scrollHeight));
  await page.locator('output[data-running=false]').waitFor();
  const paused = await status.getAttribute('data-ticks');
  await page.waitForTimeout(350); // More than two Apple II store intervals.
  assert.equal(await status.getAttribute('data-ticks'), paused);
  await page.evaluate(() => scrollTo(0, 0));
  await page.locator('output[data-running=true]').waitFor();
  await page.waitForFunction(old => document.querySelector('output')!.dataset.ticks !== old, paused);
  await command('pause');
  await page.locator('output[data-running=false]').waitFor();

  assert.equal(page.workers().length, 1);
  const closed = new Promise<void>(resolve => page.workers()[0].once('close', () => resolve()));
  const detached = page.waitForEvent('framedetached');
  await widget.evaluate(el => el.remove());
  await Promise.all([closed, detached]);
  assert.equal(page.frames().length, 1);
  assert.equal(page.workers().length, 0);
});

test('the production embed rejects unknown demos and missing or corrupt models', options, async t => {
  // A worker can start fetching its model before Chromium has attached a
  // network interceptor. Serve each fault from the real local HTTP server.
  let fault = 0;
  const { page, base } = await session(t, {
    override: path => fault && path.endsWith('-adder.rhdp') ? { status: fault, body: 'not a model' } : undefined
  });
  await page.goto(base + '/index.html?demo=unknown');
  assert.match(await page.getByRole('alert').innerText(), /Unknown demo/);
  for (const status of [404, 200]) {
    fault = status;
    await page.goto(base + '/index.html?demo=adder');
    assert.match(await page.getByRole('alert').innerText(), status === 404 ? /Cannot load/ : /digest mismatch/);
  }
  fault = 0;
  await page.getByRole('button', { name: 'Retry' }).click();
  await loaded(page);
});

test('a phone can step a never-visible widget and queue multiple inputs before it loads', options, async t => {
  const { page, base } = await session(t);
  await page.setViewportSize({ width: 375, height: 740 });
  await article(t, page, base, `
    <button>Step</button><button>Compare</button><output></output><div style="height:10000px"></div>
    <circt-widget demo="counter"></circt-widget>
    <script type="module">
      import '${base}/embed.js';
      const widget = document.querySelector('circt-widget');
      const [step, compare] = document.querySelectorAll('button');
      const result = document.querySelector('output');
      widget.addEventListener('sample', ({detail: {pins, gate, running}}) => {
        result.value = gate ? gate + '/' + pins.a + pins.b : pins.count;
        result.dataset.running = running;
      });
      step.onclick = () => {
        result.value = '';
        widget.action('reset'); widget.action('step'); widget.action('run');
      };
      compare.onclick = () => {
        widget.setAttribute('demo', 'gates');
        widget.control('a', 0);
        widget.control('b', 1);
        widget.control('gate', 'or');
        widget.control('gate', 'invalid');
      };
    </script>`);
  const result = page.locator('output');
  assert.equal(await page.locator('iframe').getAttribute('loading'), 'lazy');
  assert.equal(page.workers().length, 0);
  await page.getByText('Step').click();
  await result.filter({ hasText: /^1$/ }).waitFor();
  await page.waitForTimeout(800); // One automatic edge would advance the count.
  assert.equal(await result.innerText(), '1');
  assert.equal(await result.getAttribute('data-running'), 'false');
  // A restored frame can reload while offscreen. It must listen again
  // without starting its worker until another explicit command arrives.
  const child = page.frames().find(frame => frame.parentFrame())!;
  await child.goto(child.url());
  assert.equal(page.workers().length, 0);
  await page.getByText('Step').click();
  await result.filter({ hasText: /^1$/ }).waitFor();

  await page.context().route('**/data/*-gates.rhdp', route => route.fulfill({ status: 404 }), { times: 1 });
  await page.getByText('Compare').click();
  const retry = page.frameLocator('iframe').getByRole('button', { name: 'Retry' });
  await retry.evaluate((button: HTMLButtonElement) => button.click()); // Stay above the frame.
  await result.filter({ hasText: 'or/01' }).waitFor();
  assert.equal(await page.evaluate(() => scrollY), 0);
  await page.frameLocator('iframe').locator('[data-gate-choice=and]').click();
  await result.filter({ hasText: 'and/01' }).waitFor();
});

test('the share dialog only reports the most recent tab’s copy result', options, async t => {
  const { page, base } = await session(t);
  await page.goto(base + '/index.html?demo=adder');
  await loaded(page);
  await page.evaluate(() => Object.defineProperty(navigator, 'clipboard', {
    value: { writeText: async (value: string) => { document.body.dataset.copied = value; } }
  }));
  await page.locator('[data-action=embed]').click();
  const dialog = page.getByRole('dialog');
  const copy = dialog.locator('.dialog-footer button');
  const field = dialog.locator('textarea');
  await copy.click();
  assert.equal(await copy.innerText(), 'Copied');
  assert.equal(await copy.locator('svg').count(), 1);
  assert.equal(await page.locator('body').getAttribute('data-copied'), await field.inputValue());

  await dialog.getByText('iframe', { exact: true }).click();
  assert.equal(await copy.innerText(), 'Copy code');
  await page.evaluate(() => {
    navigator.clipboard.writeText = () => new Promise(resolve =>
      window.addEventListener('finish-copy', () => resolve(), { once: true }));
  });
  await copy.click();
  await dialog.getByText('Ruby', { exact: true }).click();
  await page.evaluate(() => window.dispatchEvent(new Event('finish-copy')));
  assert.equal(await copy.innerText(), 'Copy code');
  assert.equal(await copy.locator('svg').count(), 1);
  await page.evaluate(() => { navigator.clipboard.writeText = () => Promise.reject(); });
  await copy.click();
  assert.equal(await copy.innerText(), 'Text selected');
  assert.ok(await field.evaluate((el: HTMLTextAreaElement) => el.selectionStart === 0 && el.selectionEnd === el.value.length));
  await dialog.getByRole('button', { name: 'Close' }).click();
  await page.locator('[data-action=embed]').click();
  assert.equal(await copy.innerText(), 'Copy code');
  assert.equal(await copy.locator('svg').count(), 1);
});

test('inspect and cutaway embeds expose measured state, source and keyboard-accessible controls', options, async t => {
  const { page, base } = await session(t);
  await article(t, page, base, `<script type="module" src="${base}/embed.js"></script>
    <circt-widget demo="cpu" view="inspect" inputs="lhs=127,rhs=1" loading="eager"></circt-widget>
    <script>
      const unit = document.querySelector('circt-widget');
      unit.addEventListener('sample', e => { document.title = String(e.detail.ticks) });
      unit.addEventListener('inspect', e => { unit.dataset.probe = e.detail.signal + '/' + e.detail.ticks });
    </script>`);
  const frame = page.frameLocator('iframe');
  await frame.locator('.inspection').waitFor();
  await frame.locator('[data-action="step"]').click();
  await page.waitForFunction(() => Number(document.title) > 0);
  const ticks = await page.title();
  await page.evaluate(() => {
    const widget = document.querySelector('circt-widget') as any;
    widget.control('probe', 'acc_out');
    widget.control('cursor', 0);
  });
  await page.locator('[data-probe="acc_out/0"]').waitFor();
  await frame.locator('[data-lane][data-signal=acc_out][data-probe=active]').waitFor();
  assert.equal(await page.title(), ticks);
  assert.match(await frame.locator('.inspect-code').innerText(), /:acc_out/);
  await frame.getByRole('button', { name: 'Mark', exact: true }).click();
  await frame.getByRole('slider', { name: 'Inspect sampled history' }).press('ArrowRight');
  await frame.locator('.compare[data-cycle="0"]').waitFor({ state: 'attached' });
  const [file] = await Promise.all([
    page.waitForEvent('download'),
    frame.getByRole('button', { name: 'Download trace as CSV' }).press('Enter')
  ]);
  assert.equal(file.suggestedFilename(), 'circt-cpu-trace.csv');
  const [header, ...samples] = (await readFile(await file.path(), 'utf8')).trim().split('\r\n');
  assert.ok(header.startsWith('clock,') && header.includes('acc_out'));
  assert.equal(samples.length, Number(ticks) + 1);
  assert.ok(samples.at(-1)!.startsWith(ticks + ','));
  await frame.getByRole('button', { name: 'Live', exact: true }).click();
  await page.locator('[data-probe="acc_out/' + ticks + '"]').waitFor();

  await page.goto(base + '/index.html?demo=gameboy&view=cutaway');
  await loaded(page);
  await page.locator('.cutaway .pcb').waitFor();
  await page.locator('[data-action="layers"]').press('Enter');
  await page.locator('.cutaway[data-assembled]').waitFor();
  const before = await page.locator('[data-pin=frame]').first().innerText();
  await page.locator('[data-action=step]').click();
  await page.waitForFunction(value => document.querySelector('[data-pin=frame]')?.textContent !== value, before);
  assert.equal(Number(await page.locator('[data-pin=frame]').first().innerText()), Number(before) + 1);
  await page.locator('canvas').focus();
  await page.keyboard.down('ArrowDown');
  await page.locator('canvas[data-buttons="8"]').waitFor();
  await page.keyboard.up('ArrowDown');
  await page.locator('canvas[data-buttons="0"]').waitFor();
});

test('every inspector and preset fits at 320 pixels and rejects unknown inputs', options, async t => {
  const { page, base } = await session(t);
  const { catalog } = await import('../../widgets/options');
  await page.setViewportSize({ width: 320, height: 960 });
  for (const { demo, presets } of catalog) {
    for (const preset of ['', ...Object.keys(presets)]) {
      await page.goto(base + '/index.html?demo=' + demo + '&view=inspect&preset=' + preset);
      await loaded(page);
      await page.locator('.inspect-code').waitFor();
      for (const name of ['Timing','Path']) {
        await page.locator('.inspect-mode').getByRole('button', { name }).click();
        const { overflow, height } = await page.locator('article').evaluate(el => ({
          overflow: el.scrollWidth - el.clientWidth, height: el.scrollHeight
        }));
        assert.ok(overflow < 2 && height <= 1800, demo + '/' + preset + ': ' + overflow + 'px overflow, ' + height + 'px tall');
      }
    }
  }
  await page.goto(base + '/index.html?demo=alu&inputs=a%3D256');
  await page.getByRole('alert').getByText(/Invalid view/).waitFor();
});
test('inspection follows the first driven signal and preserves a marked vector across input changes', options, async t => {
  const { page, base } = await session(t);
  await page.goto(base + '/index.html?demo=mos6502&view=inspect');
  await loaded(page);
  const probe = page.getByRole('combobox', { name: 'Probe signal' });
  await page.locator('[data-action=reset]').click();
  await page.locator('.inspect-value').getByText('Live · read 0', { exact: true }).waitFor();
  assert.equal(await probe.inputValue(), 'nextAddr');
  assert.notEqual(await page.locator('.inspect-value output').innerText(), '—');

  await page.goto(base + '/index.html?demo=alu&view=inspect');
  await loaded(page);
  await page.getByRole('button', { name: 'Mark', exact: true }).click();
  await page.locator('[data-input=a]').fill('1');
  await page.locator('[data-input=a]').press('Enter');
  await page.locator('.inspect-value output').getByText('0x80 @ 0 → 0x02').waitFor();

  await page.goto(base + '/index.html?demo=adder&view=inspect');
  await loaded(page);
  assert.match((await page.locator('.inspect-code').getAttribute('href'))!, /\/circt-web\/blob\/[a-f0-9]{40}\/widgets\/rtl\/adder.rb#L\d+/);
});
