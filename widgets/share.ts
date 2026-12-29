import { html, render } from 'lit-html';
import { icon } from './icons';
import { titles, type Demo } from './protocol';
import adder from './rtl/adder.rb';
import gates from './rtl/gates.rb';
import counter from './rtl/counter.rb';

const sources: Partial<Record<Demo, string>> = { adder, gates, counter };
const paths: Partial<Record<Demo, string>> = { cpu: 'cpu8', mos6502: 'mos6502', gameboy: 'gameboy', riscv: 'riscv', apple2: 'apple2' };

// Plain iframes cannot ask the publisher to resize. Leave room for each
// diagram at its widest and for controls that stack at small widths.
const frameHeights: Record<Demo, number> = {
  adder: 640, gates: 510, counter: 640, cpu: 450,
  mos6502: 580, apple2: 730, riscv: 840, gameboy: 700
};

export function showShare(demo: Demo, onClose: () => void) {
  const dialog = document.querySelector<HTMLDialogElement>('#embed')!;
  const base = new URL('./', location.href).href;
  let tab = 'Embed';
  const source = sources[demo];
  const tabs = source ? ['Embed', 'iframe', 'Ruby'] : ['Embed', 'iframe'];
  const path = paths[demo];
  const repo = path ? 'circt-rb-examples/tree/main/gems/circt-' + path + '/lib/circt/examples/' + path + '/hdl' :
    'circt-web/blob/main/widgets/rtl/' + demo + '.rb';
  let revision = 0;
  function draw(label = 'Copy code') {
    const current = ++revision;
    const code = tab === 'Ruby' ? source :
      tab === 'Embed' ? `<script type="module" src="${base}embed.js"></script>
<circt-widget demo="${demo}"></circt-widget>` :
        `<iframe src="${base}index.html?demo=${demo}"
  title="${titles[demo]} simulator" loading="lazy"
  width="100%" height="${frameHeights[demo]}"
  style="border:0" allow="clipboard-write"></iframe>`;
    async function copy() {
      // Clipboard permissions can resolve after a tab change or dialog close.
      try {
        await navigator.clipboard.writeText(code!);
      } catch {
        if (current !== revision || !dialog.open) return;
        const field = dialog.querySelector('textarea')!;
        field.focus();
        field.select();
        draw('Text selected');
        return;
      }
      if (current === revision && dialog.open) draw('Copied');
    }
    render(html`
      <div class="dialog-title"><b id="dialog-title">${titles[demo]}</b>
        <button aria-label="Close" @click=${() => dialog.close()}>${icon('close')}</button>
      </div>
      <div class="choices" role="group" aria-label="Code format">${tabs.map(name => html`
        <button aria-pressed=${String(tab === name)} @click=${() => { tab = name; draw(); }}>${name}</button>`)}
      </div>
      <textarea aria-label=${tab + ' code'} readonly spellcheck="false" .value=${code!} @focus=${(e: Event) =>
        (e.currentTarget as HTMLTextAreaElement).select()}></textarea>
      <div class="dialog-footer">
        <a target="_blank" rel="noopener" href=${'https://github.com/circtio/' + repo}>Source ${icon('arrow')}</a>
        <button class="primary" @click=${copy} aria-live="polite">
          ${icon(label === 'Copied' ? 'check' : 'copy')} ${label}
        </button>
      </div>`, dialog);
  }
  draw();
  dialog.addEventListener('close', () => { revision++; onClose(); }, { once: true });
  dialog.showModal();
}
