import test from 'node:test';
import assert from 'node:assert/strict';
import type { Page } from 'playwright';
import { startBrowserTest } from './browser_test_harness';

async function command(page: Page, line: string, expected: string): Promise<string> {
  await page.click('#terminalOutput');
  await page.keyboard.type(line);
  await page.keyboard.press('Enter');
  const response = await page.waitForFunction(({ line, expected }) => {
    const output = document.querySelector<HTMLElement>('#terminalOutput');
    const text = output?.dataset.terminalText ?? output?.textContent ?? '';
    const echo = text.lastIndexOf('$ ' + line);
    const section = text.slice(echo);
    return echo >= 0 && section.includes(expected) ? section : null;
  }, { line, expected });
  const text = await response.jsonValue();
  assert.ok(text);
  return text;
}

test('the packaged terminal controls hardware without loading a language runtime', { timeout: 120_000 }, async t => {
  const session = await startBrowserTest(t);
  if (!session) return;
  const page = await session.browser.newPage();
  const requests: string[] = [];
  const errors: string[] = [];
  page.context().on('request', request => {
    const path = new URL(request.url()).pathname;
    if (/\/(?:mruby|mirb)[._]/i.test(path)) requests.push(path);
  });
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(session.baseUrl + '/?runner=cpu');
  await page.waitForFunction(() => document.querySelector('#simStatus')?.textContent?.includes('Cycle 0'));
  if (await page.locator('#terminalPanel').isHidden()) await page.click('#terminalToggleBtn');

  const help = await command(page, 'help', 'terminal uart');
  assert.doesNotMatch(help, /\b(?:irb|mirb)\b/i);
  await command(page, 'mirb', 'Unknown command: mirb');
  await command(page, 'irb 6 * 7', 'Unknown command: irb');
  await command(page, 'terminal uart status', 'terminal uart input disabled');
  await command(page, 'step 1', 'stepped 1 tick');
  const status = await command(page, 'status', 'sim=ready');
  assert.match(status, /runner=cpu .*cycle=1\b/);
  assert.deepEqual(requests, []);
  assert.deepEqual(errors, []);
  await page.close();
});
