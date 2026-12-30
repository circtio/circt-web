import test from 'node:test';
import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
import { startBrowserTest, waitForApple2Startup } from './browser_test_harness';

test('Program editor follows real instructions, pauses across tabs and resumes on the next visit',
  { timeout: 120000 }, async t => {
    const session = await startBrowserTest(t);
    if (!session) return;
    const page = await session.browser.newPage({ viewport: { width: 1340, height: 944 } });
    const errors: string[] = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(session.baseUrl + '/?runner=apple2&demo=keyboard');
    await waitForApple2Startup(page);
    await page.click('#tab-editorTab');
    const source = page.locator('#programSource');
    assert.equal(await source.isVisible(), true);
    const program = ['.org $0800', '  ldx #0', '  jmp loop', ...Array(60).fill('; padding'),
      'loop:', '  inx', '  stx $200', '  jmp loop', '.byte 0'].join('\n');
    await source.fill(program);
    await page.click('#programBuild');
    const download = async (id: string, name: string) => {
      const [file] = await Promise.all([page.waitForEvent('download'), page.click(id)]);
      assert.equal(file.suggestedFilename(), name);
      return readFile((await file.path())!);
    };
    assert.equal((await download('#programFile', 'hello.asm')).toString(), program);
    const bytes = await download('#programBin', 'hello.bin');
    assert.deepEqual([...bytes], [0xa2, 0, 0x4c, 5, 8, 0xe8, 0x8e, 0, 2, 0x4c, 5, 8, 0]);
    const map = JSON.parse((await download('#programDownloadMap', 'hello.map')).toString());
    assert.equal(map.machine, 'apple2');
    assert.equal(map.length, bytes.length);
    assert.equal(map.rows.find((row: { line: number }) => row.line === 65).address, 0x805);
    // Scroll the editable text to bring the virtualized breakpoint target into view.
    await source.evaluate(el => { el.scrollTop = el.scrollHeight; });
    await page.waitForFunction(() => document.querySelector('#programSource')!.scrollTop ===
      document.querySelector('#programGutter')!.scrollTop);
    const stop = page.locator('#programGutter [data-line="65"]');
    assert.equal(await page.locator('#programGutter [data-line="68"]').isEnabled(), false);
    await stop.click();
    assert.equal(await stop.getAttribute('aria-pressed'), 'true');
    await page.click('#programLoad');
    await page.locator('#editorProgram[data-loaded=true]').waitFor();
    await page.check('#programFollow');
    await source.focus();
    await source.evaluate((el: HTMLTextAreaElement) => { el.setSelectionRange(3, 3); el.scrollTop = 0; });
    assert.equal(await source.evaluate((el: HTMLTextAreaElement) => el.selectionStart), 3);
    await page.click('#runBtn');
    const stopped = async () => {
      await page.locator('#editorProgram[data-stopped=true]').waitFor({ state: 'attached' });
      assert.equal(await page.locator('#executionState').textContent(), 'Paused');
      return Number(await page.textContent('#cycleCount'));
    };
    const first = await stopped();
    assert.equal(await stop.getAttribute('aria-current'), 'step');
    assert.equal(await page.locator('#programMap [aria-current=step]').getAttribute('data-line'), '65');
    assert.ok(await source.evaluate(el => el.scrollTop > 0));
    assert.equal(await source.evaluate((el: HTMLTextAreaElement) => el.selectionStart), 3);
    await page.uncheck('#programFollow');
    await source.evaluate(el => { el.scrollTop = 0; });
    await page.click('#tab-memoryTab');
    await page.click('#runBtn');
    await page.waitForFunction(n => Number(document.querySelector('#cycleCount')!.textContent) > n, first);
    const second = await stopped();
    assert.ok(second > first && second - first < 100);
    assert.match(await page.innerText('#sourceStop'), /Line 65/);
    await page.check('#memoryFollowPc');
    await page.check('#memoryShowSource');
    const disassembly = page.locator('#memoryDump #memoryDisasmPre');
    await disassembly.locator('.asm-marker').filter({ hasText: /0805.*65\s+inx/ }).waitFor();
    assert.match(await page.innerText('#memoryDump #disasmTitle'), /hello\.asm/);
    await page.uncheck('#memoryShowSource');
    await page.locator('#memoryDump #disasmTitle').filter({ hasText: 'Disassembly' }).waitFor();
    await page.click('#tab-editorTab');
    assert.equal(await source.evaluate(el => el.scrollTop), 0);
    await page.click('#resetBtn');
    await page.waitForFunction(() => document.querySelector('#cycleCount')!.textContent === '0');
    await page.click('#runBtn');
    assert.equal(await stopped(), first);
    assert.equal(await source.evaluate(el => el.scrollTop), 0);
    await page.check('#programFollow');
    assert.ok(await source.evaluate(el => el.scrollTop > 0));
    // One editor step advances to the next instruction. The global clock
    // step and the independent follow preference retain their settings.
    const ticks = await page.inputValue('#stepTicks');
    await page.click('#programNext');
    await page.locator('#programGutter [data-line="66"][aria-current=step]').waitFor({ timeout: 5000 });
    assert.equal(await page.locator('#editorProgram').getAttribute('data-stopped'), 'false');
    assert.equal(await page.innerText('#executionState'), 'Paused');
    assert.match(await page.innerText('#programStatus'), /Line 66/);
    assert.equal(await page.inputValue('#stepTicks'), ticks);
    await source.focus();
    await page.keyboard.press('F10');
    await page.locator('#programGutter [data-line="67"][aria-current=step]').waitFor({ timeout: 5000 });
    await page.click('#programClear');
    assert.equal(await stop.getAttribute('aria-pressed'), 'false');
    await source.fill('no_such_opcode');
    assert.equal(await page.locator('#editorProgram').getAttribute('data-loaded'), 'false');
    await page.click('#programBuild');
    assert.match(await page.innerText('#programStatus'), /Line 1/i);
    assert.equal(await page.locator('#programLoad').isEnabled(), false);
    await page.click('#programSample');
    await page.click('#programLoad');
    await page.locator('#editorProgram[data-loaded=true]').waitFor({ state: 'attached' });
    await page.click('#runBtn');
    await page.waitForFunction(() => document.querySelector('#programDisplay .screen-output')
      ?.textContent?.includes('HELLO, CIRCT!'), null, { timeout: 10000 });
    await page.click('#pauseBtn');
    await page.click('#programSystem');
    assert.match(await page.innerText('#systemDisplay .screen-output'), /HELLO, CIRCT!/);
    assert.deepEqual(errors, []);
    await page.close();
  });

test('a whole-program paste is undoable and an oversized paste preserves the running image',
  { timeout: 60000 }, async t => {
    const session = await startBrowserTest(t);
    if (!session) return;
    const page = await session.browser.newPage({ permissions: ['clipboard-read', 'clipboard-write'] });
    await page.goto(session.baseUrl + '/?runner=cpu&view=editor');
    await page.waitForSelector('#editorProgram[data-runner=cpu] #programLoad:enabled');
    const source = page.locator('#programSource');
    const original = await source.inputValue();
    await page.click('#programHint');
    assert.ok(await page.isVisible('#programHelp'));
    await page.click('#programHint');
    assert.equal(await page.isVisible('#programHelp'), false);
    const paste = async (text: string) => {
      await page.evaluate(text => navigator.clipboard.writeText(text), text);
      await source.press('Control+v');
    };
    await page.click('#programLoad');
    await page.locator('#editorProgram[data-loaded=true]').waitFor();
    await page.click('#programGutter [data-line="2"]');
    await source.selectText();
    await paste('x'.repeat(262145));
    assert.equal((await source.inputValue()).length, original.length);
    assert.equal(await source.inputValue(), original);
    assert.match(await source.evaluate((el: HTMLTextAreaElement) => el.validationMessage), /paste.*262,144/i);
    assert.equal(await page.getAttribute('#editorProgram', 'data-loaded'), 'true');
    assert.equal(await page.getAttribute('#programGutter [data-line="2"]', 'aria-pressed'), 'true');
    const program = 'org 0\n' + 'nop\n'.repeat(5000) + 'hlt';
    await source.selectText();
    await paste(program);
    assert.equal(await source.inputValue(), program);
    assert.equal(await source.evaluate((el: HTMLTextAreaElement) => el.validationMessage), '');
    assert.equal(await page.getAttribute('#editorProgram', 'data-loaded'), 'false');
    await source.press('Control+z');
    assert.equal(await source.inputValue(), original);
    assert.equal(await page.getAttribute('#editorProgram', 'data-loaded'), 'true');
    await source.press('Control+Shift+z');
    assert.equal(await source.inputValue(), program);
    await page.click('#programBuild');
    assert.equal(await page.innerText('#programSize'), '5001 B');
    await source.press('Control+a');
    await paste('x'.repeat(262145));
    assert.equal(await source.inputValue(), program);
    assert.ok(await page.isEnabled('#programLoad'));
    await page.close();
  });

test('Source, display and build output stay separate on small screens', { timeout: 60000 }, async t => {
  const session = await startBrowserTest(t);
  if (!session) return;
  const page = await session.browser.newPage();
  await page.goto(session.baseUrl + '/?runner=ao486&view=editor');
  await page.waitForSelector('#editorProgram[data-runner=ao486]', { state: 'attached' });
  await page.waitForSelector('#programSource');
  for (const width of [320, 390, 680, 1024]) {
    await page.setViewportSize({ width, height: 770 });
    const boxes = await page.evaluate(() => {
      const rect = (key: string) => document.querySelector(key)!.getBoundingClientRect();
      return {
        overflow: document.querySelector('#editorTab')!.scrollWidth > window.innerWidth,
        overlaps: ['.program-source', '.program-screen', '.program-bytes', '.program-map', '.program-guide']
          .map(rect).some((a, i, all) => all.slice(i + 1).some(b =>
            a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top))
      };
    });
    assert.deepEqual(boxes, { overflow: false, overlaps: false }, 'Editor layout at ' + width);
  }
  await page.close();
});

// These machines exercise segmented memory, a separate Game Boy simulation
// worker and two cores that can reach the same instruction at different times.
for (const [id, label, address] of [
  ['ao486', 'write:', '2010D'],
  ['ao486_cpu', 'write:', '2010D'],
  ['gameboy', 'row:', '015B'],
  ['sparc64', 'row:', '10030']
]) {
  test(id + ' follows F9 stops into Memory and steps to the next executing core', { timeout: 90000 }, async t => {
    const session = await startBrowserTest(t);
    if (!session) return;
    const page = await session.browser.newPage({ viewport: { width: 1360, height: 880 } });
    const errors: string[] = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(session.baseUrl + '/?runner=' + id + '&view=editor');
    await page.locator('#editorProgram[data-runner=' + id + '] #programLoad:enabled').waitFor();
    const source = page.locator('#programSource');
    const line = await source.evaluate((el: HTMLTextAreaElement, label: string) => {
      const pos = el.value.indexOf(label + '\n');
      if (pos < 0) throw new Error('Missing loop ' + label);
      const caret = pos + label.length + 1;
      el.setSelectionRange(caret, caret);
      return el.value.slice(0, caret).split('\n').length;
    }, label);
    await source.press('F9');
    const pin = page.locator('#programGutter [data-line="' + line + '"]');
    assert.equal(await pin.getAttribute('aria-pressed'), 'true');
    await page.click('#programLoad');
    await page.locator('#editorProgram[data-loaded=true]').waitFor();
    await page.click('#runBtn');
    await page.locator('#editorProgram[data-stopped=true]').waitFor();
    const first = Number(await page.innerText('#cycleCount'));
    assert.equal(await pin.getAttribute('aria-current'), 'step');
    await page.click('#tab-memoryTab');
    await page.check('#memoryFollowPc');
    await page.check('#memoryShowSource');
    await page.locator('#memoryDisasmPre .asm-marker').filter({ hasText: '>> ' + address }).waitFor();
    await page.click('#runBtn');
    await page.waitForFunction(n => Number(document.getElementById('cycleCount')?.textContent) > n &&
      document.getElementById('editorProgram')?.dataset.stopped === 'true', first);
    await page.click('#sourceStop');
    assert.equal(await page.innerText('#executionState'), 'Paused');
    assert.equal(await pin.getAttribute('aria-current'), 'step');
    const next = id === 'sparc64' ? /Core 1 · Line 8$/ : new RegExp('Line ' + (line + 1) + '$');
    await source.press('F10');
    await page.locator('#programStatus').filter({ hasText: next }).waitFor();
    assert.equal(await page.innerText('#executionState'), 'Paused');
    assert.equal(await pin.getAttribute('aria-pressed'), 'true');
    assert.deepEqual(errors, []);
    await page.close();
  });
}

test('Changing stops preserves live memory, and a runner switch preserves the draft without the old stop',
  { timeout: 90000 }, async t => {
    const session = await startBrowserTest(t);
    if (!session) return;
    const page = await session.browser.newPage();
    const errors: string[] = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(session.baseUrl + '/?runner=apple2&view=editor');
    await page.waitForSelector('#editorProgram[data-runner=apple2] #programLoad:enabled');
    const source = page.locator('#programSource');
    const draft = '.org $0800\n  lda #$41\n  sta value\nspin: jmp spin\nvalue: .byte 0';
    await source.fill(draft);
    await source.press('Control+Enter');
    const spin = page.locator('#programGutter [data-line="4"]');
    await spin.click();
    await page.click('#programLoad');
    await page.locator('#editorProgram[data-loaded=true]').waitFor();
    await page.click('#runBtn');
    await page.locator('#editorProgram[data-stopped=true]').waitFor();
    const changed = page.locator('#programBytes [data-modified]');
    await changed.waitFor({ timeout: 5000 });
    assert.equal(await changed.innerText(), '41');
    await page.click('#programGutter [data-line="2"]');
    assert.equal(await changed.count(), 1, 'toggling another line must preserve the live RAM sample');
    await page.click('#programClear');
    assert.equal(await changed.count(), 1);
    assert.equal(await page.getAttribute('#editorProgram', 'data-stopped'), 'false');
    await spin.click();
    await page.uncheck('#programFollow');
    for (const runner of ['mos6502', 'apple2']) {
      await page.selectOption('#runnerSelect', runner);
      await page.click('#loadRunnerBtn');
      await page.locator('#loadRunnerBtn:enabled[data-pending=false]').waitFor();
      await page.click('#tab-editorTab');
      await page.locator('#editorProgram[data-runner=' + runner + '][data-loaded=false]').waitFor();
      assert.equal(await page.isVisible('#sourceStop'), false);
      assert.equal(await page.isVisible('#programNext'), false);
      assert.equal(await page.isChecked('#programFollow'), false);
      if (runner === 'mos6502') {
        assert.notEqual(await source.inputValue(), draft);
        assert.equal(await page.isEnabled('#programClear'), false);
      }
    }
    assert.equal(await source.inputValue(), draft);
    assert.equal(await spin.getAttribute('aria-pressed'), 'true');
    assert.deepEqual(errors, []);
    await page.close();
  });

test('Memory writes outside the program keep the source connected, replacing an instruction detaches it',
  { timeout: 90000 }, async t => {
    const session = await startBrowserTest(t);
    if (!session) return;
    const page = await session.browser.newPage();
    await page.goto(session.baseUrl + '/?runner=apple2&view=editor');
    await page.locator('#editorProgram[data-runner=apple2] #programLoad:enabled').waitFor();
    await page.fill('#programSource', 'org $0800\n  nop\nspin: jmp spin');
    await page.click('#programBuild');
    await page.click('#programGutter [data-line="3"]');
    await page.click('#programLoad');
    await page.locator('#editorProgram[data-loaded=true]').waitFor();
    await page.click('#runBtn');
    await page.locator('#editorProgram[data-stopped=true]').waitFor();
    await page.click('#tab-memoryTab');
    await page.check('#memoryShowSource');
    await page.fill('#memoryWriteValue', '0xEA');
    const write = async (address: string) => {
      await page.fill('#memoryWriteAddr', '0x' + address);
      await page.click('#memoryWriteBtn');
      await page.locator('#memoryStatus').filter({ hasText: 'Wrote $EA @ $' + address }).waitFor({ timeout: 5000 });
    };
    await write('0400');
    assert.equal(await page.isVisible('#sourceStop'), true);
    assert.equal(await page.isEnabled('#memoryShowSource'), true);
    await write('0801');
    await page.waitForSelector('#sourceStop', { state: 'hidden', timeout: 3000 });
    assert.equal(await page.isEnabled('#memoryShowSource'), false);
    await page.click('#tab-editorTab');
    assert.equal(await page.getAttribute('#editorProgram', 'data-loaded'), 'false');
    assert.equal(await page.isVisible('#programNext'), false);
    assert.match(await page.innerText('#programStatus'), /load to reconnect/i);
    await page.click('#programLoad');
    await page.locator('#editorProgram[data-loaded=true]').waitFor();
    await page.click('#runBtn');
    await page.locator('#editorProgram[data-stopped=true]').waitFor();
    assert.match(await page.innerText('#programStatus'), /Line 3/);
    await page.close();
  });
