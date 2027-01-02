import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { startBrowserTest, waitForProjectReady } from './browser_test_harness';

// The component checkout ships only fixed boards. A complete workspace
// also builds the Apple II, CPU8 and the other generated runner plans.
const apple = existsSync(new URL('../../assets/fixtures/apple2/ir/apple2.json', import.meta.url));
const cpu = existsSync(new URL('../../assets/fixtures/cpu/ir/cpu_lib_hdl.json', import.meta.url));
const initial = apple ? 'apple2' : 'riscv_pipeline';

test('Projects preserves search, selection and focus across temporary Settings visits', {
  timeout: 60000
}, async t => {
  const session = await startBrowserTest(t);
  if (!session) return;
  const page = await session.browser.newPage({ viewport: { width: 1440, height: 900 } });
  await page.goto(session.baseUrl);
  await waitForProjectReady(page);
  const query = page.getByRole('combobox', { name: 'Search projects' });
  assert.ok(await query.isVisible());
  assert.equal(await page.isVisible('#runnerSelect'), false);
  assert.equal(await page.getAttribute('#project-option-' + initial, 'aria-current'), 'page');
  assert.equal(await page.getAttribute('#currentProjectName', 'data-runner'), initial);
  assert.equal(await page.locator('#project-option-apple2').count(), Number(apple));
  await page.click('#showDemos');
  await page.locator('#demoGallery [data-demo="pipeline"]').waitFor();
  assert.equal(await page.locator('#demoGallery [data-demo="keyboard"]').count(), Number(apple));
  await page.keyboard.press('Escape');
  await page.locator('#demoGallery').waitFor({ state: 'hidden' });
  await page.keyboard.press('Control+k');
  assert.equal(await page.evaluate(() => document.activeElement?.id), 'projectSearch');
  await query.fill('pdp');
  assert.equal(await query.getAttribute('aria-activedescendant'), 'project-option-pdp1');
  await query.press('ArrowDown');
  assert.equal(await query.getAttribute('aria-activedescendant'), 'project-option-pdp11');
  await query.press('ArrowUp');
  await page.keyboard.press('Control+,');
  await page.locator('#controlsPanel').waitFor();
  assert.equal(await page.getAttribute('#settingsToggleBtn', 'aria-expanded'), 'true');
  assert.ok(await page.isVisible('#backendSelect') && await page.isVisible('#loadRunnerBtn'));
  await page.keyboard.press('Escape');
  assert.equal(await query.inputValue(), 'pdp');
  assert.equal(await page.evaluate(() => document.activeElement?.id), 'projectSearch');
  assert.equal(await query.getAttribute('aria-activedescendant'), 'project-option-pdp1');
  await query.fill('<script>');
  assert.match(await page.innerText('#projectNotice'), /No projects/);
  assert.equal(await query.getAttribute('aria-activedescendant'), null);
  await query.press('Escape');
  assert.equal(await query.inputValue(), '');
  await page.click('#closeProjectsBtn');
  assert.equal(await query.isVisible(), false);
  await page.click('#settingsToggleBtn');
  await page.click('#closeSettingsBtn');
  assert.equal(await query.isVisible(), false);
  assert.equal(await page.evaluate(() => document.activeElement?.id), 'settingsToggleBtn');
  await page.click('#settingsToggleBtn');
  await page.click('#backToProjectsBtn');
  assert.equal(await page.evaluate(() => document.activeElement?.id), 'projectSearch');
  await page.click('#projectSettingsBtn');
  await page.keyboard.press('Escape');
  assert.equal(await page.evaluate(() => document.activeElement?.id), 'projectSettingsBtn');
  await page.close();
});

test('touch drawers protect the workspace, restore the opener and load a project in one tap', {
  timeout: 60000
}, async t => {
  const session = await startBrowserTest(t);
  if (!session) return;
  const page = await session.browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  await page.goto(session.baseUrl + '/?panel=settings');
  await waitForProjectReady(page);
  assert.ok(await page.isVisible('#controlsPanel'));
  await page.tap('#backToProjectsBtn');
  assert.ok(await page.isVisible('#openHardwareArchiveBtn'));
  assert.equal(await page.evaluate(() => document.activeElement?.id), 'closeProjectsBtn');
  assert.ok(await page.isVisible('[inert] #settingsToggleBtn'));
  await page.tap('#projectSettingsBtn');
  await page.keyboard.press('Escape');
  assert.ok(await page.isVisible('#projectSearch'));
  await page.tap('#closeProjectsBtn');
  assert.equal(await page.isVisible('#workspaceSidebar'), false);
  assert.equal(await page.getByRole('heading', { level: 1, name: 'CIRCT Simulator' }).count(), 1);
  assert.equal(await page.evaluate(() => document.activeElement?.id), 'sidebarToggleBtn');
  await page.tap('#sidebarToggleBtn');
  await page.fill('#projectSearch', 'HP-35');
  await page.tap('#project-option-hp35');
  await page.locator('#currentProjectName[data-runner="hp35"]').waitFor();
  await waitForProjectReady(page);
  assert.equal(await page.isVisible('#workspaceSidebar'), false);
  await page.tap('#currentProjectBtn');
  assert.equal(await page.getAttribute('#project-option-hp35', 'aria-current'), 'page');
  await page.tap('#settingsBackdrop', { position: { x: 372, y: 100 } });
  assert.equal(await page.isVisible('#workspaceSidebar'), false);
  await page.close();
});

test('terminal loads and the custom IR editor stay in sync with the committed runner', {
  timeout: 90000
}, async t => {
  const session = await startBrowserTest(t);
  if (!session) return;
  const page = await session.browser.newPage({ viewport: { width: 1340, height: 760 } });
  await page.goto(session.baseUrl + '/?runner=pdp1');
  await waitForProjectReady(page);
  await page.fill('#projectSearch', 'custom');
  await page.press('#projectSearch', 'Enter');
  await page.locator('#controlsPanel #irJson').waitFor();
  await waitForProjectReady(page);
  assert.equal(await page.inputValue('#backendSelect'), 'interpreter');
  assert.match(await page.innerText('#runnerStatus'), cpu ? /Custom design.*cpu8bit/ : /Custom design.*riscv/i);
  assert.match(await page.inputValue('#sampleSelect'), cpu ? /cpu_lib_hdl\.json/ : /rv32_pipeline\/model\.json/);
  await page.focus('#irJson');
  await page.keyboard.press('Control+k');
  assert.equal(await page.evaluate(() => document.activeElement?.id), 'irJson');
  await page.keyboard.press('Escape');
  await page.click('#terminalToggleBtn');
  await page.locator('#terminalOutput canvas').waitFor();
  async function command(text: string) {
    await page.click('#terminalOutput');
    await page.keyboard.type(text);
    await page.keyboard.press('Enter');
  }
  await command('runner apollo');
  await page.locator('#currentProjectName[data-runner="apollo"]').waitFor();
  await waitForProjectReady(page);
  assert.equal(await page.getAttribute('#project-option-apollo', 'aria-current'), 'page');
  await command('config show');
  await page.locator('#controlsPanel').waitFor();
  await command('config hide');
  await page.locator('#projectsPanel').waitFor();
  await page.close();
});
