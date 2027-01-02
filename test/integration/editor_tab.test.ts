import test from 'node:test';
import assert from 'node:assert/strict';
import { startBrowserTest, waitForProjectReady } from './browser_test_harness';

test('Editor opens assembly directly and a retired example cannot override the requested view', { timeout: 60000 }, async t => {
  const session = await startBrowserTest(t);
  if (!session) return;
  const page = await session.browser.newPage();
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(session.baseUrl + '/?runner=ao486&view=memory&example=half-adder');
  // The full 486 ships with the standalone simulator, even without web:generate.
  await page.waitForSelector('#editorProgram[data-runner=ao486] #programLoad:enabled', { state: 'attached' });
  await waitForProjectReady(page);
  assert.equal(await page.locator('.tab-panel.active').getAttribute('id'), 'memoryTab');
  await page.click('#tab-editorTab');
  await page.locator('#programSource').waitFor();
  assert.equal(await page.locator('.editor-modes, #editorWorkspace, #editorExercise, #editorRunnerTrace').count(), 0);
  assert.ok(await page.inputValue('#programSource'));
  assert.equal(await page.locator('#programLoad').isEnabled(), true);
  assert.deepEqual(errors, []);
});
