import './components/shell/ui/panel';
import './components/gameboy/ui/panel';
import { startMainApp } from './core/bootstrap';

// Pages cannot set the isolation headers used by the Ruby runtime. Install
// the worker before starting any simulator, then reload only once it can
// serve the document. Starting both races the first WASM fetch on WebKit.
async function needsIsolatedReload(): Promise<boolean> {
  if (!window.isSecureContext || window.crossOriginIsolated || window.top !== window) return false;
  const host = location.hostname;
  if (!host.endsWith('.github.io') &&
      !['circt.io', 'www.circt.io', 'localhost', '127.0.0.1', '[::1]'].includes(host)) return false;

  let timer: number | undefined;
  try {
    const workers = navigator.serviceWorker;
    if (!workers || workers.controller) return false;
    const install = async () => {
      const registration = await workers.register('./coi-serviceworker.js');
      if (!registration) return false;
      registration.waiting?.postMessage({ type: 'activate' });
      return (await workers.ready).scope === registration.scope;
    };
    // Keep the board usable when a private window blocks service workers
    // or an offline host never finishes registration.
    const timeout = new Promise<false>(resolve => {
      timer = window.setTimeout(() => resolve(false), 4000);
    });
    return await Promise.race([install(), timeout]);
  } catch (error) {
    console.warn('Could not enable cross-origin isolation:', error);
    return false;
  } finally {
    window.clearTimeout(timer);
  }
}

if (await needsIsolatedReload()) location.reload();
else startMainApp();
