import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import type { FrameLocator } from 'playwright';
import { demos, presets, type Demo, type Sample } from '../../widgets/protocol';
import schematics from '../../widgets/models/schematics.json';
import { startBrowserTest } from './browser_test_harness';

const options = { skip: process.env.RHDL_TEST_WIDGETS !== '1', timeout: 90_000 };
const routes: Record<Demo, Record<string, typeof schematics.cpu.acc_out>> = schematics;
type Host = HTMLElement & {
  control(name: string, value: number | string): void;
  requestTrace(): void;
  samples?: Sample[];
};

// Use the same trace subscription an article uses. No synthetic pin values,
// injected worker replies, or reconstruction of a clock from row indices.
async function session(t: TestContext) {
  const env = await startBrowserTest(t);
  assert.ok(env, 'The widget suite requires Playwright and Chromium');
  const page = await env.browser.newPage({ viewport: { width: 1080, height: 960 } });
  page.setDefaultTimeout(10_000);
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  t.after(() => assert.deepEqual(errors, []));
  const url = env.baseUrl + '/probe-host';
  await page.route(url, route => route.fulfill({
    contentType: 'text/html',
    body: '<!doctype html><script type="module" src="/embed/v1/embed.js"></script><body></body>'
  }));
  await page.goto(url);
  const frame = page.frameLocator('iframe');
  const host = page.locator('circt-widget');
  const control = (name: string, value: string | number) =>
    host.evaluate((el, arg) => (el as Host).control(arg.name, arg.value), { name, value });
  async function trace(previous = -1) {
    await page.waitForFunction(tick => {
      const latest = document.querySelector<Host>('circt-widget')?.samples?.at(-1);
      return latest && latest.ticks !== tick;
    }, previous);
    return host.evaluate(el => (el as Host).samples!);
  }
  async function open(demo: Demo, preset = '') {
    await page.evaluate(async args => {
      await customElements.whenDefined('circt-widget');
      const widget = document.createElement('circt-widget') as Host;
      widget.setAttribute('demo', args.demo);
      widget.setAttribute('view', 'inspect');
      if (args.preset) widget.setAttribute('preset', args.preset);
      widget.addEventListener('trace', event => {
        widget.samples = (event as CustomEvent<{ rows: Sample[] }>).detail.rows;
      });
      document.body.replaceChildren(widget);
      widget.requestTrace();
    }, { demo, preset });
    await frame.locator('#widget[aria-busy=false]').waitFor();
    assert.equal(await frame.getByRole('alert').count(), 0, demo + '/' + preset);
    return trace();
  }
  return { open, frame, control, trace, probe: frame.getByRole('combobox', { name: 'Probe signal' }) };
}

function formatted(value: number, bits: number) {
  return bits <= 4 ? String(value) : '0x' + (value >>> 0).toString(16).toUpperCase().padStart(Math.ceil(bits / 4), '0');
}

async function checkSample(frame: FrameLocator, demo: Demo, rows: Sample[], index: number, context: string) {
  const { ticks, pins } = rows[index];
  const previous = rows[index - 1]?.pins;
  const state = await frame.locator('article').evaluate(article => {
    const drawing = article.querySelector('[aria-label="Schematic"]')!;
    const wires = Array.from(drawing.querySelectorAll<SVGGElement>('g[data-signal]:not([data-gate])'), g => ({
      id: g.dataset.signal!, level: g.dataset.level, net: g.dataset.net, bits: g.dataset.bits,
      active: g.dataset.probe, changed: !!g.dataset.changed, title: g.querySelector('title')!.textContent!,
      reading: Array.from(g.querySelectorAll('text')).at(-1)?.textContent,
      drawn: !!g.querySelector('.wire')?.getBoundingClientRect().width,
      marker: !!g.querySelector('.probe-marker')?.getBoundingClientRect().width
    }));
    const lanes = Array.from(article.querySelectorAll<SVGGElement>('.waves g[data-signal]'), g => ({
      id: g.dataset.signal!, label: g.dataset.lane!, active: g.dataset.probe,
      samples: Array.from(g.querySelectorAll('[data-tick]'), cell => ({
        tick: Number(cell.getAttribute('data-tick')), tip: cell.querySelector('title')!.textContent!
      }))
    }));
    return {
      wires, lanes, tick: Number(drawing.getAttribute('data-tick')),
      cursor: Number(article.querySelector('.waves .cursor')!.getAttribute('data-cycle')),
      probe: article.querySelector<HTMLSelectElement>('.inspect-value select')!.value,
      output: article.querySelector<HTMLOutputElement>('.inspect-value output')!.value
    };
  });
  const logic = demo === 'gates' || demo === 'adder';
  const note = context + ' at ' + ticks;
  assert.equal(state.cursor, ticks, note);
  if (!logic) assert.equal(state.tick, ticks, note);
  assert.ok(state.probe && state.wires.some(w => w.id === state.probe), note);
  assert.equal(state.output, formatted(pins[state.probe], routes[demo][state.probe].bits), note);
  assert.deepEqual(new Set(state.wires.map(w => w.id)), new Set(state.lanes.map(l => l.id)), note);
  for (const wire of state.wires) {
    const { id } = wire;
    const path = routes[demo][id];
    const message = note + ' · ' + id;
    assert.ok(wire.drawn, message);
    assert.equal(wire.level, pins[id] === 0 ? '0' : '1', message);
    const value = formatted(pins[id], path.bits);
    assert.ok(wire.title.endsWith('= ' + value), wire.title);
    assert.equal(wire.active === 'active', state.probe === id, message);
    if (logic) {
      assert.equal(wire.marker, state.probe === id, message);
      continue;
    }
    assert.equal(wire.reading, value, message);
    assert.equal(wire.changed, previous?.[id] !== undefined && previous[id] !== pins[id], message);
    assert.equal(wire.net, path.net, message);
    assert.equal(Number(wire.bits), path.bits, message);
    assert.ok(wire.title.includes(path.from.block + '.' + path.from.port + ' → ' +
      path.to.block + '.' + path.to.port), wire.title);
  }
  for (const { id, label, active, samples } of state.lanes) {
    assert.equal(active === 'active', state.probe === id, note);
    assert.ok(samples.some(cell => cell.tick === ticks), note);
    const bit = /^Count\[(\d)\]$/.exec(label);
    for (const { tick, tip } of samples) {
      const value = rows.find(row => row.ticks === tick)!.pins[id];
      const text = value === undefined ? 'unknown' : bit ? String(value >> Number(bit[1]) & 1) : formatted(value, routes[demo][id].bits);
      assert.ok(tip.endsWith('= ' + text), note + ' · ' + tip);
    }
  }
}

test('every demo and preset renders measured wire levels and timing cells at live and historical samples', options, async t => {
  const { frame, open, trace } = await session(t);
  for (const demo of demos) for (const preset of ['', ...Object.keys(presets[demo] ?? {})]) {
    const context = [demo, preset].filter(Boolean).join('/');
    const initial = await open(demo, preset);
    if (demo === 'adder' || demo === 'gates') await frame.locator('button[data-pin=a]').click();
    else if (demo === 'pipeline') await frame.getByText('MEM/WB wins').click();
    else if (demo === 'alu') await frame.locator('[data-input=op]').selectOption('1');
    else await frame.locator('[data-action=step]').click();
    const rows = await trace(initial.at(-1)!.ticks);
    assert.ok(rows.length >= 2, context);
    await checkSample(frame, demo, rows, rows.length - 1, context);
    const tick = rows.at(-2)!.ticks;
    await frame.locator('.waves [data-probe=active]').first().locator('[data-tick="' + tick + '"]').click();
    await checkSample(frame, demo, rows, rows.length - 2, context);
  }
});

test('every selectable probe has a measured wire and matching timing lane', options, async t => {
  const { frame, open, probe } = await session(t);
  for (const demo of demos) {
    const rows = await open(demo);
    for (const id of Object.keys(routes[demo])) {
      const label = demo + '.' + id;
      assert.notEqual(rows.at(-1)!.pins[id], undefined, label);
      await probe.selectOption(id);
      assert.equal(await probe.inputValue(), id, label);
      await checkSample(frame, demo, rows, rows.length - 1, label);
    }
  }
});

test('the adder probe stays clear of the OR gate and the output at layout boundaries', options, async t => {
  const env = await startBrowserTest(t);
  assert.ok(env);
  const page = await env.browser.newPage({ reducedMotion: 'reduce', hasTouch: true });
  await page.goto(env.baseUrl + '/embed/v1/index.html?demo=adder&view=inspect&probe=cout');
  await page.locator('.diagram .probe-marker').waitFor();
  await page.evaluate(() => document.fonts.ready);
  for (const width of [320, 470, 471, 790, 975, 976, 1040, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    const gaps = await page.evaluate(async () => {
      await new Promise<void>(done => requestAnimationFrame(() => requestAnimationFrame(() => done())));
      const box = (selector: string) => document.querySelector(selector)!.getBoundingClientRect();
      const ring = box('.diagram .probe-marker');
      return [ring.left - box('[data-gate=or]').right, box('[data-pin=cout]').left - ring.right,
        box('[data-pin=b] .pin-name').top - box('[data-pin=a] .track').bottom];
    });
    // A ring touching the OR symbol can be mistaken for an inverter.
    for (const gap of gaps) assert.ok(gap > 2, 'clearance at ' + width + 'px was ' + gap);
  }
  await page.locator('.waves [data-signal=b] [data-tick="0"]').tap();
  await page.locator('.diagram [data-signal=b] .probe-marker').waitFor();
  await page.locator('.diagram [data-signal=a].junction').tap();
  await page.locator('.waves [data-signal=a][data-probe=active]').waitFor();
  assert.equal(await page.locator('.waves .cursor').getAttribute('data-cycle'), '0');
});

test('CPU8 accumulator drives ALU input A across writeback, including nonzero bus transitions', options, async t => {
  const { frame, open, trace, control, probe } = await session(t);
  await open('cpu');
  await control('seek', 21);
  const rows = await trace(0);
  assert.equal(rows.at(-1)!.ticks, 21);
  for (const { pins, ticks } of rows) assert.equal(pins.alu__a, pins.acc_out, 'clock ' + ticks);
  await probe.selectOption('alu__a');
  const wire = frame.locator('.schematic [data-signal=alu__a]');
  const lane = frame.locator('.waves [data-signal=alu__a]');
  for (const [clock, value] of [[15, '0x03'], [16, '0x08']]) {
    await lane.locator('[data-tick="' + clock + '"]').click();
    assert.equal(await wire.getAttribute('data-probe'), 'active');
    assert.equal(await wire.getAttribute('data-level'), '1');
    assert.equal(await wire.getAttribute('data-changed'), clock === 16 ? 'true' : null);
    assert.match((await wire.locator('title').textContent())!, /acc\.q → alu\.a/);
    assert.equal(await frame.locator('.net-info output').innerText(), value);
    assert.equal(await frame.locator('.inspect-value output').innerText(), value);
  }
  await frame.getByRole('button', { name: 'Bus value format' }).click();
  assert.equal(await frame.locator('.net-info output').innerText(), '8');
  assert.match((await lane.locator('[data-tick="16"] title').textContent())!, /= 8$/);
});

test('reset distinguishes the next 6502 fetch address from a missing completed read', options, async t => {
  const { frame, open, trace, control, probe } = await session(t);
  const initial = await open('mos6502');
  await frame.locator('[data-action=reset]').click();
  const reset = await trace(initial.at(-1)!.ticks);
  assert.equal(reset.length, 1);
  assert.equal(reset[0].ticks, 0);
  assert.equal(reset[0].pins.data, undefined);
  assert.equal(await probe.inputValue(), 'nextAddr');
  assert.equal(await frame.locator('.net-info output').innerText(), '0x8000');
  await control('probe', 'data');
  const data = frame.locator('.schematic [data-signal=data]');
  await data.waitFor();
  assert.equal(await probe.inputValue(), 'data');
  assert.equal(await data.getAttribute('data-level'), 'x');
  assert.ok(await data.locator('.wire').getAttribute('stroke-dasharray'));
  assert.equal(await frame.locator('.net-info output').innerText(), 'Unavailable');
  assert.equal(await frame.locator('.waves [data-signal=data] .unknown').count(), 1);
  await frame.locator('[data-action=step]').click();
  const { pins } = (await trace(0)).at(-1)!;
  assert.deepEqual([pins.addr, pins.data, pins.nextAddr], [0x8000, 0x6c, 0x8001]);
  assert.equal(await data.getAttribute('data-net'), 'data_in');
  assert.equal(await data.getAttribute('data-level'), '1');
  assert.equal(await data.locator('.wire').getAttribute('stroke-dasharray'), null);
  assert.equal(await frame.locator('.net-info output').innerText(), '0x6C');
});

test('adder carry routing stays selected and a NOT gate ignores a second input probe', options, async t => {
  const { frame, open, control, probe } = await session(t);
  await open('adder');
  const carry = frame.locator('button[data-output=carry_in_bit]');
  for (let i = 0; i < 2; i++) {
    await carry.click();
    assert.equal(await probe.inputValue(), 'carry_in_bit');
    assert.equal(await carry.getAttribute('aria-pressed'), 'true');
    const inputs = await frame.locator('.diagram g[data-probe=input]:not([data-gate])')
      .evaluateAll(elements => elements.map(el => el.getAttribute('data-signal')).sort());
    assert.deepEqual(inputs, ['cin', 'propagate_bit']);
    assert.equal(await frame.locator('.diagram [data-gate=and][data-probe=output]').getAttribute('data-signal'), 'carry_in_bit');
  }
  await open('gates');
  await frame.locator('[data-gate-choice=not]').click();
  await control('probe', 'b');
  await control('cursor', 0);
  await frame.locator('.waves .cursor[data-cycle="0"]').waitFor();
  assert.equal(await probe.inputValue(), 'not_out');
  assert.equal(await frame.locator('.waves [data-probe=active]').getAttribute('data-signal'), 'not_out');
  assert.equal(await frame.locator('[data-signal=b]').count(), 0);
});
