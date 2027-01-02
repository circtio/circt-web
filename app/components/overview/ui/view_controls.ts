import type { RuntimeContext } from '../../../types/runtime';
import type { ControllerRegistry } from '../../../types/services';
import type { AppState } from '../../../types/state';
import { isAo486Runner } from '../../ao486/preset';
import { isProcessor } from '../../processors/experiments';
import { isSerial, type Runner } from '../lib/catalog';
import { LivePanels } from './live_panels';
import { SoundPanel } from './sound_panel';

const defaultPanels = ['controller', 'display', 'diagram'];
const element = (id: string) => document.getElementById(id)!;

// Keep one renderer, transform and probe selection. The dashboard owns the
// full panel and its position. System borrows that panel only while visible.
export class ViewControls {
  private root = element('ioTab');
  private choices = Array.from(element('systemViews').querySelectorAll<HTMLInputElement>('input'));
  private io = element('systemIO');
  private monitors = element('systemMonitors');
  private game = element('gameboyPanel');
  private enabled = new Set(defaultPanels);
  private schematic = document.querySelector<HTMLElement>('.component-visual-panel')!;
  private viewport = element('systemSchematic').querySelector<HTMLElement>('[data-embedded-schematic]')!;
  private home = document.createComment('Schematic panel');
  private live: LivePanels;
  private sound: SoundPanel;
  private runner: Runner = 'generic';
  private ready = false;
  private active = false;

  constructor(runtime: RuntimeContext, private state: AppState, private app: ControllerRegistry) {
    this.live = new LivePanels(runtime, state, app);
    this.sound = new SoundPanel(runtime, state, app);
  }

  initialize(params: URLSearchParams, signal: AbortSignal, expand: (tab: string) => void) {
    const requested = params.get('panels');
    if (requested !== null) {
      const names = requested.split(',');
      const valid = this.choices.filter(c => names.includes(c.value));
      if (valid.length || requested === 'none') this.enabled = new Set(valid.map(c => c.value));
    }
    for (const control of this.choices) {
      control.addEventListener('change', () => {
        if (control.checked) this.enabled.add(control.value);
        else this.enabled.delete(control.value);
        this.update();
      }, { signal });
    }
    const hide = (name: string) => {
      this.enabled.delete(name);
      this.update();
      this.choices.find(c => c.value === name)?.focus({ preventScroll: true });
    };
    this.root.addEventListener('hide-panel', e => hide((e as CustomEvent).detail), { signal });
    this.root.addEventListener('click', e => {
      const target = (e.target as Element).closest<HTMLElement>('[data-hide],[data-expand]');
      if (target?.dataset.hide) hide(target.dataset.hide);
      if (target?.dataset.expand) expand(target.dataset.expand);
    }, { signal });
    element('systemRestore').addEventListener('click', () => {
      this.enabled = new Set(defaultPanels);
      this.update();
    }, { signal });
    this.ready = true;
    this.onTab(this.state.activeTab);
  }

  loaded(runner: Runner) {
    this.runner = runner;
    this.live.loaded(runner);
    this.sound.loaded(runner);
    element('inputName').textContent = isAo486Runner(runner) ? 'PC keyboard'
      : isSerial(runner) ? 'Serial console' : 'Keyboard';
    for (const control of this.choices) {
      control.disabled = (control.value === 'controller' && (isProcessor(runner) || ['sparc64', 'generic'].includes(runner)))
        || (control.value === 'sound' && !this.sound.supported)
        || (control.value === 'memory' && runner === 'generic');
      control.parentElement!.title = control.disabled ? 'Unavailable on this machine' : '';
    }
    if (this.ready) this.update();
  }

  onTab(tab: string) {
    this.active = tab === 'ioTab';
    if (this.ready) this.update();
  }

  get displayEnabled() { return this.enabled.has('display'); }
  revealDisplay() {
    if (this.displayEnabled) return;
    this.enabled.add('display');
    this.update();
  }
  get diagramEnabled() { return this.enabled.has('diagram'); }

  share(link: string) {
    const panels = this.choices.filter(c => !c.disabled && c.checked).map(c => c.value);
    if (this.choices.every(c => c.disabled || c.checked === defaultPanels.includes(c.value))) return link;
    const url = new URL(link);
    url.searchParams.set('panels', panels.join(',') || 'none');
    return url.href;
  }

  private update() {
    const game = this.runner === 'gameboy';
    for (const c of this.choices) {
      c.checked = !c.disabled && this.enabled.has(c.value);
      const panel = element(c.getAttribute('aria-controls')!);
      panel.hidden = !c.checked || (game && (c.value === 'controller' || c.value === 'display'));
    }
    this.game.toggleAttribute('hide-display', !this.displayEnabled);
    this.game.toggleAttribute('hide-controller', !this.enabled.has('controller'));
    const show = (name: string) => this.choices.some(c => c.value === name && c.checked);
    this.io.hidden = !show('display') && !show('controller') && !show('sound');
    this.monitors.hidden = !show('waveforms') && !show('memory');
    this.root.classList.toggle('show-diagram', this.diagramEnabled);
    const columns = [this.io, element('systemDiagramPanel'), element('systemSchematic'), this.monitors]
      .filter(p => !p.hidden);
    this.root.classList.toggle('stacked-views', columns.length > 2);
    for (const el of this.root.querySelectorAll('.span-row')) el.classList.remove('span-row');
    if (columns.length % 2) columns.at(-1)!.classList.add('span-row');
    element('systemEmpty').hidden = !!columns.length;
    const embedded = this.home.isConnected;
    if (show('schematic') && this.active) {
      if (!embedded) {
        this.schematic.before(this.home);
        this.viewport.append(this.schematic);
      }
      // The active tab changes after onTab. Wait for its real dimensions.
      queueMicrotask(() => {
        if (this.home.isConnected && this.active) this.app.components.refreshExplorer();
      });
    } else if (embedded) {
      this.home.replaceWith(this.schematic);
    }
    if (this.active) {
      if (this.displayEnabled) this.app.apple2.refreshScreen();
      this.app.sim.refreshStatus();
    }
  }

  sync() {
    this.live.sync();
    this.sound.sync();
  }

  dispose() {
    this.live.dispose();
    this.sound.dispose();
    if (this.home.isConnected) this.home.replaceWith(this.schematic);
  }
}
