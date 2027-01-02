// SPDX-License-Identifier: MIT
import type { RuntimeContext } from '../../types/runtime';
import type { ControllerRegistry } from '../../types/services';
import type { AppState } from '../../types/state';
import { viewLink } from '../overview/lib/catalog';
import { isHistorical, type Historical } from '../processors/history';
import { WorkerSimulator } from '../sim/runtime/worker_simulator';
import { getRunSpeed, setRunSpeed } from '../sim/services/speed';
import { archiveName } from './catalog';
import { createArchivePanel } from './panel';
import { archiveRoute } from './routes';
import { ArchiveMeter, preparePreview, type ArchiveSpeed, type PreviewSession } from './session';

const message = (error: unknown) => error instanceof Error ? error.message : String(error);

// The current design can be viewed in either surface. Browsing another
// machine holds that design in place until the user explicitly opens one.
export class HardwareArchive {
  private readonly shell = document.getElementById('appShell')!;
  private readonly launcher = document.getElementById('openHardwareArchiveBtn')!;
  private readonly events = new AbortController();
  private readonly panel = createArchivePanel(document.getElementById('hardwareArchive')!, {
    select: id => this.navigate(id),
    back: () => this.back(),
    open: () => void this.action(() => this.open()),
    toggle: () => void this.action(() => this.toggle()),
    step: () => void this.action(() => this.step()),
    reset: () => void this.action(() => this.reset()),
    speed: mode => this.speed(mode),
    input: (word, start) => this.input(word, start),
    media: bytes => this.action(() => this.reset(bytes)),
    retry: () => { if (this.active) void this.show(this.active); }
  });
  private active?: Historical;
  private last: Historical = 'atari2600';
  private previousURL = '';
  private previousTitle = '';
  private selection?: AbortController;
  private held?: { sim: unknown; running: boolean };
  private preview?: PreviewSession;
  private meter = new ArchiveMeter();
  private busy = false;

  constructor(private runtime: RuntimeContext, private state: AppState, private app: ControllerRegistry) {}

  private get transport() { return this.runtime.transport!; }
  private get original() {
    const sim = this.runtime.sim;
    return sim instanceof WorkerSimulator ? sim.runnerId : this.app.runner.currentPreset().id;
  }

  initialize() {
    const { signal } = this.events;
    this.launcher.addEventListener('click', () => {
      const id = this.original;
      this.navigate(isHistorical(id) ? id : this.last);
    }, { signal });
    window.addEventListener('hashchange', this.route, { signal });
    window.addEventListener('popstate', this.route, { signal });
    document.addEventListener('keydown', event => {
      if (this.active && event.key === 'Escape' && !event.defaultPrevented && !event.isComposing) {
        event.preventDefault();
        this.back();
      }
    }, { signal });
    document.addEventListener('visibilitychange', () => {
      this.meter = new ArchiveMeter();
      this.preview?.visibilityChanged();
    }, { signal });
    const id = archiveRoute(location.hash);
    if (id) void this.show(id, true);
  }

  private navigate(id: Historical) {
    if (this.busy || this.active === id) return;
    if (!this.active) this.previousURL = location.href;
    history.pushState(history.state, '', '#archive/' + id);
    this.route();
  }

  private route = () => {
    if (this.busy) return;
    const id = archiveRoute(location.hash);
    if (id === this.active) return;
    if (id) void this.show(id);
    else this.leave();
  };

  private back() {
    if (this.busy || !this.active) return;
    history.pushState(history.state, '', this.previousURL);
    this.leave();
  }

  private discardPreview() {
    this.panel.release();
    this.selection?.abort();
    this.selection = undefined;
    this.preview?.dispose();
    this.preview = undefined;
  }

  private resumeHeld() {
    const held = this.held;
    this.held = undefined;
    const sim = this.runtime.sim;
    if (held?.running && sim && held.sim === sim && !this.state.running &&
        !this.runtime.workerError && !(sim instanceof WorkerSimulator && sim.finished)) {
      void this.transport.run();
    }
  }

  private async show(id: Historical, direct = false) {
    if (!this.active) {
      this.previousTitle = document.title;
      if (!this.previousURL) {
        const url = new URL(location.href);
        url.hash = '';
        this.previousURL = url.href;
      }
      this.runtime.overview!.releaseInputs();
      this.runtime.overview!.archiveSample = this.sample;
      this.shell.inert = true;
      this.shell.hidden = true;
    }
    this.discardPreview();
    this.active = this.last = id;
    const { signal } = this.selection = new AbortController();
    const original = this.original;
    this.panel.show(id, original, isHistorical(original) ? archiveName(original) : this.app.runner.getPreset(original).label);
    document.title = archiveName(id) + ' · Hardware archive · circt.io';
    if (this.runtime.sim instanceof WorkerSimulator && original === id && !this.runtime.sim.closed) {
      this.meter = new ArchiveMeter();
      this.resumeHeld();
      if (direct && !this.state.cycle && !this.state.running && !this.runtime.sim.finished) {
        await this.transport.run();
      }
      this.sample(true);
      return;
    }
    if (!this.held) {
      this.held = { sim: this.runtime.sim, running: this.state.running };
      if (this.held.running) this.transport.pause();
    }
    const fail = (error: unknown) => { if (!signal.aborted) this.panel.error(message(error)); };
    try {
      const session = await preparePreview(id, this.app.runner, this.runtime, signal, {
        update: snapshot => { if (!signal.aborted) this.panel.update(snapshot); }, fail
      });
      if (signal.aborted) return session.dispose();
      this.preview = session;
      session.start();
    } catch (error) {
      fail(error);
    }
  }

  private sample = (force = false) => {
    if (!this.active || this.held || document.hidden) return;
    const { sim, workerError } = this.runtime;
    if (workerError) return this.panel.error(workerError);
    if (!(sim instanceof WorkerSimulator) || sim.runnerId !== this.active ||
        (!this.state.running && sim.pendingAdvance)) return;
    const next = this.meter.sample(sim, this.state.cycle, this.state.running, getRunSpeed(this.runtime), force);
    if (next) this.panel.update(next);
  };

  // Do not let Step, Reset, media insertion or a history transition race
  // the final hardware snapshot used to transfer ownership of a worker.
  private async action(operation: () => Promise<void>) {
    if (this.busy || !this.active || (this.held && !this.preview)) return false;
    this.busy = true;
    this.panel.busy(true);
    try {
      await operation();
      return true;
    } catch (error) {
      this.panel.error(message(error));
      return false;
    } finally {
      this.busy = false;
      this.panel.busy(false);
      this.route();
    }
  }

  private async toggle() {
    if (this.preview) return this.preview.toggle();
    if (this.state.running) this.transport.pause();
    else await this.transport.run();
  }

  private async step() {
    if (this.preview) return this.preview.step();
    if (this.runtime.sim instanceof WorkerSimulator && this.runtime.sim.finished) await this.reset();
    await this.app.sim.step('clock');
  }

  private async reset(media?: Uint8Array | null) {
    if (this.preview) return this.preview.reset(media);
    if (!await this.transport.reset({ media })) throw new Error('The board could not be reset.');
    if (media !== undefined) await this.transport.run();
  }

  private input(word: number, start: boolean) {
    if (this.preview) return this.preview.input(word, start);
    const sim = this.runtime.sim;
    if (this.held || !(sim instanceof WorkerSimulator) || sim.runnerId !== this.active) return;
    void sim.panelInput(word).catch(error => {
      if (sim === this.runtime.sim && sim.runnerId === this.active) this.panel.error(message(error));
    });
    if (start && !this.state.running) void this.transport.run();
  }

  private speed(mode: ArchiveSpeed) {
    if (this.preview) return this.preview.changeSpeed(mode);
    setRunSpeed(this.runtime, mode);
    (document.getElementById('runSpeed') as HTMLSelectElement).value = mode;
    this.meter = new ArchiveMeter();
    this.sample(true);
  }

  private async open() {
    const id = this.active!;
    let resume = false;
    if (this.preview) {
      const prepared = await this.preview.handoff();
      await this.app.runner.loadPreset({ presetOverride: this.app.runner.getPreset(id), prepared });
      if (this.runtime.sim !== prepared.worker) {
        throw new Error(this.runtime.workerError || 'Could not open this board in the simulator.');
      }
      // The simulator now owns this worker. Leaving must not destroy it.
      this.preview = this.held = undefined;
      this.speed(prepared.speed);
      resume = prepared.running;
    }
    history.pushState(history.state, '', viewLink(location.href, id, 'ioTab', getRunSpeed(this.runtime)));
    this.leave(true);
    if (resume) await this.transport.run();
  }

  private leave(open = false) {
    this.discardPreview();
    this.active = undefined;
    // Browser Back can revisit an older archive entry after Open. Its
    // query names the replaced project. Return to the board we kept.
    this.previousURL = location.href;
    this.panel.hide();
    document.title = this.previousTitle;
    this.shell.hidden = false;
    this.shell.inert = false;
    const overview = this.runtime.overview!;
    overview.archiveSample = undefined;
    if (open) {
      this.app.shell.setActiveTab('ioTab');
      overview.views.revealDisplay();
    }
    this.resumeHeld();
    this.app.sim.refreshStatus();
    window.dispatchEvent(new Event('resize'));
    const target = open ? document.getElementById('runBtn') :
      this.launcher.getClientRects().length ? this.launcher : document.getElementById('sidebarToggleBtn');
    target?.focus({ preventScroll: true });
  }

  dispose() {
    this.events.abort();
    this.discardPreview();
    this.panel.dispose();
    if (this.runtime.overview) this.runtime.overview.archiveSample = undefined;
  }
}
