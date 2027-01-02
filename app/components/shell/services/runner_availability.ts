import type { MergedDomRefs } from '../../../types/dom';

// A preset change can replace the worker before its first reset has finished.
// Leave individual disabled states (e.g. unsupported memory writes) to each board.
export function setRunnerBusy(dom: Pick<MergedDomRefs,
  'viewer' | 'runBtn' | 'projectList' | 'projectSearch' | 'openHardwareArchiveBtn' | 'currentProjectBtn'
  | 'runnerSelect' | 'backendSelect' | 'loadRunnerBtn'>, busy: boolean) {
  const transport = dom.runBtn?.closest?.<HTMLElement>('.transport');
  if (transport) transport.inert = busy;
  for (const control of [dom.projectSearch, dom.openHardwareArchiveBtn, dom.currentProjectBtn]) {
    if (control) control.disabled = busy;
  }
  // Terminal and demo loads must lock the advanced backend controls too.
  for (const control of [dom.runnerSelect, dom.backendSelect, dom.loadRunnerBtn]) {
    if (control && 'disabled' in control) control.disabled = busy;
  }
  if (dom.projectList) {
    dom.projectList.inert = busy;
    dom.projectList.setAttribute?.('aria-busy', String(busy));
  }
  if (dom.viewer) {
    dom.viewer.inert = busy;
    dom.viewer.setAttribute?.('aria-busy', String(busy));
  }
}
