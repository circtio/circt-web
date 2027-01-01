import test from 'node:test';
import assert from 'node:assert/strict';
import type { Page } from 'playwright';

import { startBrowserTest } from './browser_test_harness';

type TerminalTextElement = Element & {
  dataset?: DOMStringMap;
  value?: string;
};

async function ensureTerminalOpen(page: Page): Promise<void> {
  await page.waitForSelector('#terminalPanel', { state: 'attached', timeout: 20000 });
  await page.waitForSelector('#terminalToggleBtn:enabled', { timeout: 20000 });
  const hidden = await page.$eval('#terminalPanel', (panel) => (panel as HTMLElement).hidden);
  if (hidden) {
    await page.click('#terminalToggleBtn');
  }
  await page.waitForFunction(() => {
    const panel = document.querySelector('#terminalPanel');
    return panel instanceof HTMLElement && panel.hidden === false;
  }, null, { timeout: 20000 });
}

async function readTerminalOutput(page: Page): Promise<string> {
  return page.$eval(
    '#terminalOutput',
    (el) => {
      const terminalEl = el as TerminalTextElement;
      return String(terminalEl.dataset?.terminalText ?? terminalEl.value ?? terminalEl.textContent ?? '');
    }
  );
}

async function runTerminalCommand(page: Page, command: string, expectedMarker: string, timeoutMs = 60000): Promise<void> {
  await page.click('#terminalOutput');
  await page.keyboard.type(command);
  await page.keyboard.press('Enter');
  const started = Date.now();

  while (Date.now() - started < timeoutMs) {
    const text = await readTerminalOutput(page);
    const commandPos = text.lastIndexOf(`$ ${command}`);

    if (commandPos >= 0) {
      const section = text.slice(commandPos);
      if (section.includes(expectedMarker)) {
        return;
      }
      if (section.includes('__RHDL_MIRB_ERROR__:') || section.toLowerCase().includes('error:')) {
        throw new Error(`Terminal command failed for "${command}":\n${section.slice(-600)}`);
      }
    }

    await page.waitForTimeout(200);
  }

  const tail = (await readTerminalOutput(page)).slice(-1200);
  throw new Error(`Timed out waiting for terminal marker "${expectedMarker}" after command "${command}".\nTail:\n${tail}`);
}

test('terminal mirb supports one-shot and session flows', { timeout: 300000 }, async (t) => {
  const session = await startBrowserTest(t, { assets: 'mirb' });
  if (!session) return;
  const { browser, baseUrl } = session;

  const page = await browser.newPage();
  const pageErrors: string[] = [];
  const consoleErrors: string[] = [];

  page.on('pageerror', (err) => {
    const message = String(err?.message || err);
    pageErrors.push(message);
  });
  page.on('console', (msg) => {
    if (msg.type() === 'error') {
      const text = msg.text();
      if (text.includes('Failed to load resource: the server responded with a status of 404')) {
        return;
      }
      consoleErrors.push(text);
    }
  });

  await page.goto(`${baseUrl}/index.html`, { waitUntil: 'domcontentloaded' });
  await ensureTerminalOpen(page);

  await runTerminalCommand(page, 'irb 6 * 7', '=> 42');
  await runTerminalCommand(page, 'irb "require \'rhdl\'; RHDL.minimal_runtime?"', '=> true');
  await runTerminalCommand(page, 'irb "require \'circt\'; CIRCT::Component == RHDL::Sim::Component"', '=> true');
  // Verify the packaged filesystem as well as Ruby's loaded constants.
  // The browser has neither RubyGems nor a host compiler.
  const standalone = [
    "require 'circt/sim/ruby'",
    "class Inverter < CIRCT::Component",
    'input :a', 'output :y', 'behavior { y <= a ^ 1 }', 'end',
    "dut = Inverter.new('inv')", 'dut.set_input(:a, 0)', 'dut.propagate',
    "paths = %w[/circt/core.rb /rhdl/synth.rb /rhdl/dsl/codegen.rb /rhdl/sim/native /rhdl/codegen /circt/typed]",
    '[dut.get_output(:y), CIRCT.respond_to?(:compile), paths.any? { |path| File.exist?(path) }]'
  ].join('; ');
  await runTerminalCommand(page, `irb "${standalone}"`, '=> [1, false, false]');

  // Exercise branch priority and read freshly written vector lanes in the same evaluation.
  const decoder = [
    "require 'circt/dsl'", 'class Decoder < CIRCT::Component',
    'input :sel, width: 2', 'output :value, width: 4', 'output :flag',
    'input :a, width: 4', 'vec :stages, count: 3, width: 4', 'output :lane, width: 4',
    'behavior do',
    'stages.count.times { |i| stages[i] = a + i + 1 }', 'lane <= stages[sel]',
    'case_of sel do |c|', 'c.when([0, 1]) { value <= 5 }', 'c.when(1) { value <= 9 }',
    'c.default { value <= 2 }', 'end',
    'if_chain do |c|', 'c.when_cond(sel < 2) { flag <= 1 }', 'c.else_do { flag <= 0 }', 'end',
    'end', 'end', "decoder = Decoder.new('decode')",
    '[0, 1, 2, 3].map do |i|', 'decoder.set_input(:a, i)', 'decoder.set_input(:sel, i)', 'decoder.propagate',
    '[decoder.get_output(:value), decoder.get_output(:flag), decoder.get_output(:lane)]', 'end'
  ].join('; ');
  await runTerminalCommand(page, `irb "${decoder}"`, '=> [[5, 1, 1], [5, 1, 3], [2, 0, 5], [2, 0, 6]]');

  // An explicit Behavior mixin has the same ordered writes and fixed mux width.
  const branches = [
    "require 'circt/sim/ruby'", 'class OrderedPaths < CIRCT::Component',
    'include CIRCT::DSL::Behavior', 'input :sel',
    'output :rebound, width: 8', 'output :negative, width: 8',
    'behavior do', 'negative <= mux(sel, -1, 0xcf)', 'selected = sel == 1', 'if_chain do',
    'when_cond(selected) do', 'rebound <= 0x108', 'rebound <= rebound + 2', 'end',
    'else_do { rebound <= -2 }', 'end', 'end', 'end',
    "paths = OrderedPaths.new('paths')", '[0, 1].map do |i|',
    'paths.set_input(:sel, i)', 'paths.propagate',
    '[paths.get_output(:rebound), paths.get_output(:negative)]', 'end'
  ].join('; ');
  await runTerminalCommand(page, `irb "${branches}"`, '=> [[254, 207], [10, 255]]');

  // Check power-on state before reset and exercise active-low reset inference.
  const register = `
    require 'rhdl'
    Register = Class.new(RHDL::Sim::SequentialComponent) do
      include RHDL::DSL::Sequential
      input :clk
      input :resetn
      input :mode, width: 2
      output :q, width: 8
      sequential clock: :clk, reset: :resetn, reset_values: { q: 7 }, initial_values: { q: 23 } do
        q <= if_chain(width: 8).when_cond(mode < 2, 42).else_val(case_of(mode, { 2 => 19, default: 66 }))
      end
    end
    reg = Register.new
    samples = [reg.get_output(:q)]
    [0, 1, 2, 3, 0].each do |m|
      reg.set_input(:mode, m)
      reg.set_input(:resetn, m == 0 ? 0 : 1)
      [0, 1].each { |v| reg.set_input(:clk, v); reg.propagate }
      samples << reg.get_output(:q)
    end
    samples
  `.trim().split('\n').map(line => line.trim()).join('; ');
  await runTerminalCommand(page, `irb "${register}"`, '=> [23, 7, 42, 19, 66, 7]');

  // In mruby, inherited runs after the body of Class.new. Exercise the
  // transferred ports and connections by changing a child input twice.
  const hierarchy = `
    require 'rhdl'
    class Header < RHDL::Sim::Bundle
      field :valid
    end
    Packet = Class.new(Header) { field :payload, width: 8 }
    class IOData8Bit < RHDL::Sim::Component
      input :d, width: 8
      output :y, width: 8
      behavior { y <= d ^ 15 }
    end
    class Base < RHDL::Sim::Component
      parameter :width, default: 1
      input :start
    end
    Unit = Class.new(Base) do
      parameter :width, default: 8
      input_bundle :bus, Packet, flipped: true
      input_vec :lane, count: 2
      wire :stage, width: :width
      output :out, width: :width
      instance :child, IOData8Bit
      port :bus_payload => :stage
      port :stage => [:child, :d]
      port [:child, :y] => :out
    end
    u = Unit.new.cache_combinational_behavior!(static_expressions: true)
    samples = [199, 3].map do |value|
      u.set_input(:bus_payload, value)
      u.propagate
      u.get_output(:out)
    end
    [samples, u.inputs.size, Unit._bundle_defs.size, Unit._vec_defs.size, (-3).bit_length]
  `.trim().split('\n').map(line => line.trim()).join('; ');
  await runTerminalCommand(page, `irb "${hierarchy}"`, '=> [[200, 12], 5, 1, 1, 2]');

  // mruby ignores the block passed to Hash#to_h. Check the actual parameter
  // bindings as well as both sets of pins on the overridden and default instances.
  const vectors = [
    "require 'rhdl'", 'class PortGroup < RHDL::Sim::Component',
    'parameter :lanes, default: 1', 'input :enabled', 'input_vec :word, count: :lanes',
    'output_vec :result, count: :lanes', 'end',
    '[PortGroup.new(lanes: 3), PortGroup.new].map { |g| [g.parameter_values[:lanes], g.inputs.size, g.outputs.size] }'
  ].join('; ');
  await runTerminalCommand(page, `irb "${vectors}"`, '=> [[3, 4, 3], [1, 2, 1]]');

  await runTerminalCommand(page, 'mirb', 'mirb session started');
  await runTerminalCommand(page, 'n = 10', '=> 10');
  // Hiding the terminal or opening the assembly editor must keep Ruby's session.
  await page.click('#terminalToggleBtn');
  await page.click('#tab-editorTab');
  const source = page.locator('#programSource');
  const draft = (await source.inputValue()) + '\n; local draft';
  await source.fill(draft);
  await ensureTerminalOpen(page);
  await runTerminalCommand(page, 'n + 5', '=> 15');
  await runTerminalCommand(page, 'exit', 'mirb session closed');
  await runTerminalCommand(page, 'mirb 9 - 4', '=> 5');
  assert.equal(await source.inputValue(), draft);

  const terminalOutput = await readTerminalOutput(page);
  assert.doesNotMatch(terminalOutput || '', /mirb execution timed out/);
  assert.deepEqual(pageErrors, [], `Unhandled page errors: ${pageErrors.join(' | ')}`);
  assert.deepEqual(consoleErrors, [], `Console errors: ${consoleErrors.join(' | ')}`);
});
