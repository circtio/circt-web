import { html, render } from 'lit-html';
import { embedCode, type EmbedOptions } from './options';
import probes from './models/probes.json';
import { icon } from './icons';
import { showWidgetDialog } from './dialog';
import { titles, type Demo } from './protocol';
import adder from './rtl/adder.rb';
import gates from './rtl/gates.rb';
import counter from './rtl/counter.rb';

const sources: Partial<Record<Demo, string>> = { adder, gates, counter };
export function showShare(demo: Demo, onClose: () => void, options: EmbedOptions) {
  const dialog = document.querySelector<HTMLDialogElement>('#embed')!;
  const base = new URL('./', location.href).href;
  let tab = 'Embed';
  const source = sources[demo];
  const tabs = source ? ['Embed', 'iframe', 'Ruby'] : ['Embed', 'iframe'];
  const repo = Object.values(probes[demo])[0].url.split('#')[0];
  let revision = 0;
  function draw(label = 'Copy code') {
    const current = ++revision;
    const code = tab === 'Ruby' ? source : embedCode(base, demo, options, tab);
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
        <a target="_blank" rel="noopener" href=${repo}>Source ${icon('arrow')}</a>
        <button class="primary" @click=${copy} aria-live="polite">
          ${icon(label === 'Copied' ? 'check' : 'copy')} ${label}
        </button>
      </div>`, dialog);
  }
  draw();
  dialog.addEventListener('close', () => { revision++; onClose(); }, { once: true });
  showWidgetDialog(dialog);
}
