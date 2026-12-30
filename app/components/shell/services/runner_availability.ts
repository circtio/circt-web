import type { MergedDomRefs } from '../../../types/dom';

// A preset change can replace the worker before its first reset has finished.
// Leave individual disabled states (e.g. unsupported memory writes) to each board.
export function setRunnerBusy(dom: Pick<MergedDomRefs, 'viewer' | 'runBtn'>, busy: boolean) {
  const transport = dom.runBtn?.closest?.<HTMLElement>('.transport');
  if (transport) transport.inert = busy;
  if (dom.viewer) {
    dom.viewer.inert = busy;
    dom.viewer.setAttribute?.('aria-busy', String(busy));
  }
}
