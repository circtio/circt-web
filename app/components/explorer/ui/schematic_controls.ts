import {
  fitViewport, schematicBounds,
  type GraphViewport, type RenderList, type RenderNet, type RenderSymbol, type ThemePalette
} from '@circt/visualizer';
import type { ComponentNode, ExplorerStateLike } from '../lib/types';
import { schematicStyle } from './schematic_style';

interface ControlOptions {
  canvas: HTMLCanvasElement;
  state: ExplorerStateLike;
  focus: ComponentNode;
  list: RenderList;
  viewport: GraphViewport;
  repaint: () => void;
  select: () => void;
  tracing: () => boolean;
}

type Target = RenderNet | RenderSymbol;
const title = (target: Target) => target.signalName || target.label?.split('\n')[0] || ('path' in target && target.path) || '';

/** Per-layout controls. They read the same model and viewport as the renderer,
 * and never start a simulator or request another ELK layout. */
export function attachSchematicControls({
  canvas, state, focus, list, viewport, repaint, select, tracing
}: ControlOptions) {
  const panel = canvas.closest?.('.component-visual-panel');
  const toolbar = panel?.querySelector<HTMLElement>('.component-graph-controls');
  const surface = canvas.parentElement;
  if (!panel || !toolbar || !surface) return;
  const abort = new AbortController();
  const options = { signal: abort.signal };
  const doc = canvas.ownerDocument;
  if (!doc.querySelector('style[data-schematic]')) {
    const style = doc.createElement('style');
    style.dataset.schematic = '';
    style.textContent = schematicStyle;
    doc.head.append(style);
  }
  panel.classList.add('schematic-ready');
  canvas.tabIndex = 0;
  canvas.setAttribute('aria-label', 'Schematic for ' + focus.path + '. Arrow keys pan. Plus and minus zoom. F fits the design. Zero resets.');
  canvas.dataset.schematicLayer = 'drawing';

  const search = doc.createElement('form');
  search.className = 'schematic-search';
  search.setAttribute('role', 'search');
  search.innerHTML = `<input type="search" placeholder="Signal or module" aria-label="Find a signal or module"
    autocomplete="off" spellcheck="false" list="schematicTargets">
    <datalist id="schematicTargets"></datalist>
    <button type="submit" title="Find the next matching signal or module">Find</button>`;
  const input = search.querySelector('input')!;
  const suggestions = search.querySelector('datalist')!;
  toolbar.prepend(search);
  const actions = doc.createElement('div');
  actions.className = 'schematic-actions';
  actions.innerHTML = `<button type="button" data-fit title="Fit entire design (F)">Fit</button>
    <span data-scale></span>
    <button type="button" data-trace title="Record waveforms. Wire colors follow live samples even when recording is off."></button>`;
  toolbar.append(actions);
  const scale = actions.querySelector<HTMLElement>('[data-scale]')!;
  const trace = actions.querySelector<HTMLButtonElement>('[data-trace]')!;
  const footer = doc.createElement('div');
  footer.className = 'schematic-probe';
  footer.innerHTML = `<strong data-name></strong><output data-value></output><span data-info></span>
    <button type="button" data-center>Center</button><button type="button" data-open>Open module</button>
    <button type="button" data-clear aria-label="Clear selection">Clear</button>`;
  surface.after(footer);
  const label = footer.querySelector<HTMLElement>('[data-name]')!;
  const info = footer.querySelector<HTMLElement>('[data-info]')!;
  const value = footer.querySelector<HTMLOutputElement>('[data-value]')!;
  const center = footer.querySelector<HTMLButtonElement>('[data-center]')!;
  const open = footer.querySelector<HTMLButtonElement>('[data-open]')!;
  const clear = footer.querySelector<HTMLButtonElement>('[data-clear]')!;

  const overview = doc.createElement('canvas');
  overview.width = 156;
  overview.height = 106;
  overview.dataset.schematicLayer = 'overview';
  overview.setAttribute('aria-label', 'Design overview. Select a point to center the schematic.');
  overview.title = 'Center on this part of the design';
  surface.append(overview);
  const ctx = overview.getContext('2d');
  const size = () => ({ width: surface.clientWidth, height: surface.clientHeight });
  const symbols = list.symbols.filter(n => n.componentId && (n.type === 'component' || n.type === 'focus'));
  const targets: Target[] = [...symbols, ...list.nets];
  for (const target of targets) {
    const entry = doc.createElement('option');
    entry.value = title(target);
    if (entry.value) suggestions.append(entry);
  }
  // Large designs may start zoomed into a single block. Make the rest of
  // this level accessible without knowing module names or panning the canvas.
  const children = symbols.filter(n => n.componentId !== focus.id);
  const modules = doc.createElement('select');
  modules.className = 'schematic-modules';
  modules.setAttribute('aria-label', 'Open child module');
  modules.innerHTML = '<option value="" disabled selected>Modules</option>';
  for (const child of children) {
    const option = doc.createElement('option');
    option.value = child.componentId!;
    option.textContent = title(child);
    modules.append(option);
  }
  if (children.length) search.after(modules);
  modules.addEventListener('change', () => {
    const child = children.find(n => n.componentId === modules.value);
    if (child) choose(child, true);
  }, options);
  let selected: Target | undefined;
  let bounds: ReturnType<typeof schematicBounds> = null;
  let overviewView: GraphViewport;
  let lastView = '';

  const status = doc.createElement('div');
  status.className = 'schematic-status';
  status.setAttribute('role', 'status');
  status.textContent = list.symbols.length ? 'Routing ' + list.nets.length + ' nets…' : 'Loading schematic…';
  surface.append(status);
  const fitButton = actions.querySelector<HTMLButtonElement>('[data-fit]')!;
  const findButton = search.querySelector<HTMLButtonElement>('button')!;
  fitButton.disabled = findButton.disabled = input.disabled = true;
  function layoutError() {
    status.textContent = 'Unable to route this schematic. Reopen the module to retry.';
  }
  function layoutReady() {
    bounds = schematicBounds(list);
    if (!bounds) {
      status.textContent = 'No schematic elements for this module.';
      return;
    }
    fitButton.disabled = findButton.disabled = input.disabled = false;
    status.remove();
    overviewView = fitViewport(bounds, overview.width, overview.height, 6);
    lastView = '';
  }
  function drawOverview(palette: ThemePalette) {
    if (!ctx || !bounds) return;
    const { width, height } = size();
    const { x, y, scale } = viewport;
    const key = [width, height, x, y, scale, selected?.id, palette.surface].join('/');
    if (key === lastView) return;
    lastView = key;
    overview.hidden = (bounds.right - bounds.left) * scale < width && (bounds.bottom - bounds.top) * scale < height;
    if (overview.hidden) return;
    const map = overviewView;
    ctx.clearRect(0, 0, overview.width, overview.height);
    for (const symbol of list.symbols) {
      const w = Math.max(2, (symbol.width || 0) * map.scale);
      const h = Math.max(2, (symbol.height || 0) * map.scale);
      ctx.fillStyle = symbol === selected ? palette.selected : symbol.type === 'component' ? palette.componentBorder : palette.netBorder;
      ctx.fillRect(map.x + (symbol.x || 0) * map.scale - w / 2, map.y + (symbol.y || 0) * map.scale - h / 2, w, h);
    }
    const box = [map.x - x / scale * map.scale, map.y - y / scale * map.scale,
      width / scale * map.scale, height / scale * map.scale] as const;
    ctx.fillStyle = palette.selected + '28';
    ctx.strokeStyle = palette.selected;
    ctx.lineWidth = 1.5;
    ctx.fillRect(...box);
    ctx.strokeRect(...box);
  }
  function panOverview(event: PointerEvent) {
    if (!bounds) return;
    const rect = overview.getBoundingClientRect();
    const x = ((event.clientX - rect.left) * overview.width / rect.width - overviewView.x) / overviewView.scale;
    const y = ((event.clientY - rect.top) * overview.height / rect.height - overviewView.y) / overviewView.scale;
    viewport.x = size().width / 2 - x * viewport.scale;
    viewport.y = size().height / 2 - y * viewport.scale;
    repaint();
  }
  overview.addEventListener('pointerdown', event => {
    overview.setPointerCapture(event.pointerId);
    panOverview(event);
  }, options);
  overview.addEventListener('pointermove', event => {
    if (overview.hasPointerCapture(event.pointerId)) panOverview(event);
  }, options);

  let lastFit: GraphViewport | undefined;
  function fit() {
    const { width, height } = size();
    lastFit = fitViewport(bounds, width, height, 32);
    Object.assign(viewport, lastFit);
  }
  function refit(): boolean {
    if (!lastFit || lastFit.x !== viewport.x || lastFit.y !== viewport.y || lastFit.scale !== viewport.scale) return false;
    fit();
    return true;
  }
  function centerOn(target: Target, showContext = false) {
    const { width, height } = size();
    // A system link on a phone should show the surrounding logic as well
    // as the selected bus. Manual searches can still zoom all the way in.
    const span = Math.max(showContext ? 420 : 1, target.width || 1);
    viewport.scale = Math.max(.65, Math.min(1.25, (width - 36) / span));
    viewport.x = width / 2 - (target.x || 0) * viewport.scale;
    viewport.y = height / 2 - (target.y || 0) * viewport.scale;
  }
  // Wait for real route coordinates before centering a system overview link.
  // Consume the request only once, so later polls never move the viewport.
  function centerOnOpen() {
    const signal = state.components.graphHighlightedSignal;
    if (!signal?.centerOnOpen || !bounds) return;
    delete signal.centerOnOpen;
    const target = list.nets.find(net => net.signalName === signal.signalName || (!!net.liveName && net.liveName === signal.liveName));
    if (!target) return;
    input.value = title(target);
    centerOn(target, true);
  }
  function choose(target?: Target, drill = false) {
    const c = state.components;
    c.graphLastTap = null;
    c.graphHighlightedSignal = target?.type === 'net'
      ? { signalName: target.signalName || null, liveName: target.liveName || null } : null;
    c.graphSelectedId = null;
    if (target && 'componentId' in target && target.componentId) {
      c.selectedNodeId = target.componentId;
      c.graphSelectedId = target.componentId;
      if (drill) {
        c.graphFocusId = target.componentId;
        c.graphShowChildren = true;
      }
    }
    if (target && !drill) centerOn(target);
    if (!target) input.value = '';
    select();
  }

  function find() {
    const query = input.value.trim().toLowerCase();
    if (!query) return choose();
    const matches = targets.filter(n => title(n).toLowerCase().includes(query) || n.liveName?.toLowerCase() === query);
    const exact = matches.find(n => title(n).toLowerCase() === query || n.liveName?.toLowerCase() === query);
    if (!matches.length) {
      input.setCustomValidity('No matching signal or module in this view.');
      input.reportValidity();
      return;
    }
    const i = selected ? matches.indexOf(selected) : -1;
    choose(exact ?? matches[(i + 1) % matches.length]);
  }

  function refreshValue() {
    const active = tracing();
    const text = active ? 'Stop trace' : 'Start trace';
    if (trace.textContent !== text) {
      trace.textContent = text;
      trace.setAttribute('aria-pressed', String(active));
    }
    if (!selected || selected.type !== 'net') return;
    const next = (selected as RenderNet).displayValue ?? 'Unavailable';
    if (value.value !== next) value.value = next;
  }

  function render(palette: ThemePalette) {
    const selectedId = state.components.graphSelectedId;
    const signal = state.components.graphHighlightedSignal;
    const target = signal
      ? list.nets.find(n => !!n.liveName && n.liveName === signal.liveName || !!n.signalName && n.signalName === signal.signalName)
        || list.nets.find(n => n.selected)
      : selectedId ? list.symbols.find(n => n.componentId === selectedId && (n.type === 'component' || n.type === 'focus')) : undefined;
    const percent = Math.round(viewport.scale * 100) + '%';
    if (scale.textContent !== percent) scale.textContent = percent;
    if (selected !== target || !label.textContent) {
      selected = target;
      const isNet = target?.type === 'net';
      const bits = (target as RenderNet | undefined)?.signalWidth || 1;
      label.textContent = target ? title(target) : list.symbols.length + ' symbols · ' + list.nets.length + ' nets';
      label.title = label.textContent;
      info.textContent = !target ? 'Live samples · Select a wire or open a module' : isNet
        ? bits + (bits === 1 ? ' bit' : ' bits') : 'Module';
      open.hidden = !target || isNet || (target as RenderSymbol).componentId === focus.id;
      value.hidden = !isNet;
      center.hidden = clear.hidden = !target;
    }
    refreshValue();
    drawOverview(palette);
  }

  // Repaint the same routes when the shell switches light/dark mode.
  doc.getElementById('themeSelect')?.addEventListener('change', repaint, options);
  panel.closest('#componentGraphTab')?.addEventListener('schematic-probe', event => {
    const net = list.nets.find(n => n.id === (event as CustomEvent<string>).detail);
    if (!net || !bounds) return;
    input.setCustomValidity('');
    input.value = title(net);
    choose(net);
    canvas.focus({ preventScroll: true });
    canvas.scrollIntoView({ block: 'nearest' });
  }, options);
  // WebKit can consume Enter in a native datalist without submitting the
  // form. Preserve native suggestion selection, then handle the key release
  // only when neither a replacement nor a submit already ran the search.
  let pendingEnter = false;
  function submitQuery() {
    pendingEnter = false;
    find();
  }
  search.addEventListener('submit', event => { event.preventDefault(); submitQuery(); }, options);
  input.addEventListener('keydown', event => {
    pendingEnter = event.key === 'Enter' && !event.isComposing;
  }, options);
  input.addEventListener('keyup', event => {
    if (event.key === 'Enter' && pendingEnter && !event.isComposing) submitQuery();
  }, options);
  input.addEventListener('input', event => {
    input.setCustomValidity('');
    if (!input.value) choose();
    // A datalist selection is an atomic replacement, independent of Enter.
    else if ((event as InputEvent).inputType === 'insertReplacementText') submitQuery();
  }, options);
  center.addEventListener('click', () => { if (selected) { centerOn(selected); repaint(); } }, options);
  open.addEventListener('click', () => choose(selected, true), options);
  clear.addEventListener('click', () => choose(), options);
  fitButton.addEventListener('click', () => { fit(); repaint(); }, options);
  trace.addEventListener('click', () => doc.getElementById(tracing() ? 'traceStopBtn' : 'traceStartBtn')?.click(), options);
  canvas.addEventListener('keydown', event => {
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    switch (event.key) {
      case 'ArrowLeft': viewport.x += 64; break;
      case 'ArrowRight': viewport.x -= 64; break;
      case 'ArrowUp': viewport.y += 64; break;
      case 'ArrowDown': viewport.y -= 64; break;
      case 'F': case 'f': fit(); repaint(); break;
      case 'Escape': choose(); break;
      case 'Enter': if (!open.hidden) choose(selected, true); break;
      case '0': doc.getElementById('componentGraphResetViewBtn')?.click(); break;
      case '+': case '=': doc.getElementById('componentGraphZoomInBtn')?.click(); break;
      case '-': doc.getElementById('componentGraphZoomOutBtn')?.click(); break;
      default: return;
    }
    if (event.key.startsWith('Arrow')) repaint();
    event.preventDefault();
    event.stopPropagation();
  }, options);

  return {
    render, refreshValue, layoutReady, layoutError, refit, centerOnOpen,
    destroy() {
      abort.abort();
      panel.classList.remove('schematic-ready');
      for (const element of [overview, search, modules, footer, actions, status]) element.remove();
    }
  };
}
