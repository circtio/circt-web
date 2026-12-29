import { html, nothing, render } from 'lit';
import type { SparcCore, SparcProgress } from './progress';
import { SPARC_STYLE } from './style';

const decimal = new Intl.NumberFormat('en-US');
const formatWord = (value?: bigint | null) => value == null ? '—' : decimal.format(value);

// The core reads, its store to shared RAM and the final mailbox write are
// separate events. Never substitute a calculated answer for a missing store.
function displayStage(progress: SparcProgress | null) {
  if (!progress) return 'Awaiting data';
  const { status, cores } = progress;
  if (status === 'passed') return 'Verified';
  if (status === 'failed') return 'Check failed';
  if (status === 'timeout') return 'Timed out';
  if (progress.result != null) return 'Result stored';
  if (cores.every(c => c.reduction != null)) return 'Both totals stored';
  if (cores.some(c => c.reduction != null)) return '1 of 2 totals';
  if (cores.every(c => c.partial != null)) return 'Partials shared';
  if (cores.some(c => c.partial != null)) return '1 of 2 partials';
  const inputs = cores[0].inputs.length + cores[1].inputs.length;
  return `${cores[0].count + cores[1].count} of ${inputs} read`;
}

export function sparcDisplayState(progress: SparcProgress | null) {
  return { stage: displayStage(progress), result: formatWord(progress?.result) };
}

function corePanel(id: number, core?: SparcCore) {
  const published = core?.partial != null;
  const label = published ? 'Partial' : 'From reads';
  const value = formatWord(core?.partial ?? core?.sum);
  const inputs = core?.inputs ?? [null, null, null, null];
  const count = core ? `${core.count}/${inputs.length} read` : '—';
  return html`<section class="sp-core" data-core=${id} aria-label=${`Core ${id}`}>
    <header>
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="M5 5h14v14H5z M9 9h6v6H9z M9 2v3m6-3v3M9 19v3m6-3v3M2 9h3m-3 6h3m14-6h3m-3 6h3"/>
      </svg>
      <h3>Core ${id}</h3><span>Strand ${core?.strand ?? '—'}</span>
    </header>
    <div class="sp-inputs">
      ${inputs.map((input, i) => {
        const read = !!(core && core.readMask & (1 << i));
        const text = input == null ? '—' : `${input}²`;
        return html`${i ? html`<span aria-hidden="true">+</span>` : nothing}
          <b data-read=${String(read)} title=${`${text} · ${read ? 'Read' : 'Pending'}`}>${text}</b>`;
      })}
    </div>
    <div class="sp-work" role="group" aria-label=${`${count} · ${label} ${value}`}>
      <span>${count}</span>
      <span title=${published ? 'Partial sum written to shared RAM' : 'Sum of squares calculated from observed input reads'}>${label}</span>
      <b data-stored=${String(published)} title=${value}>${value}</b>
    </div>
  </section>`;
}

function total(id: number, core?: SparcCore, peer?: SparcCore) {
  const value = formatWord(core?.reduction);
  return html`<div class="sp-total" data-core=${id} role="group" aria-label=${`Core ${id} total`}>
    <span>${formatWord(core?.partial)}</span> + <span>${formatWord(peer?.partial)}</span> =
    <b title=${value}>${value}</b>
  </div>`;
}

export function renderSparcDisplay(container: HTMLElement, progress: SparcProgress | null) {
  const [left, right] = progress?.cores ?? [];
  const { stage, result } = sparcDisplayState(progress);
  render(html`<style>${SPARC_STYLE}</style>
    <div class="sp-board" data-status=${progress?.status ?? 'pending'}>
      ${corePanel(0, left)}${corePanel(1, right)}
      <div class="sp-shared">
        ${progress?.cores.map((core, id) => html`<i data-core=${id} aria-hidden="true"
          data-in=${String(core.partial != null)} data-out=${String(core.reduction != null)}></i>`)}
        <span>Shared RAM</span>
      </div>
      ${total(0, left, right)}${total(1, right, left)}
      <div class="sp-result" role="status" aria-atomic="true">
        <span>Result</span><b title=${result}>${result}</b><strong>${stage}</strong>
      </div>
    </div>`, container);
}
