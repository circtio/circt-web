import { html, type TemplateResult } from 'lit-html';

/** Only measured values with a matching Ruby probe can select a waveform. */
export function probe(pin: string, content: TemplateResult, inspect: boolean) {
  if (!inspect || !pin) return content;
  return html`<button type="button" data-watch=${pin} title=${'Probe ' + pin}
    aria-label=${'Probe ' + pin}>${content}</button>`;
}
