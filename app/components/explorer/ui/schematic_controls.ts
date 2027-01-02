import {
  type GraphViewport, type RenderNet, type RenderSymbol, type ThemePalette
} from '@circt/visualizer';
import type { ComponentModel, ExplorerStateLike } from '../lib/types';
import type { SchematicBoard, SchematicGroup } from '../lib/schematic_board';
import { hasHierarchySource } from '../lib/hierarchy_source';
import { attachSchematicOverview, type OutlineLayers } from './schematic_overview';
import { schematicStyle } from './schematic_style';

interface ControlOptions {
  canvas: HTMLCanvasElement;
  state: ExplorerStateLike;
  model: ComponentModel;
  board: SchematicBoard;
  outlines: OutlineLayers;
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
  canvas, state, model, board, outlines, viewport, repaint, select, tracing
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
  const { list } = board;
  const currentGroup = () => board.groups.get(state.components.graphFocusId || '') || board.root;
  const ownerOf = (target?: Target) => target?.type === 'net'
    ? board.owners.get(target.id) : (target as RenderSymbol | undefined)?.componentId;
  const selectedGroup = () => board.groups.get(ownerOf(selected) || '') || currentGroup();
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
    <span data-scale title="Zoom relative to the full design"></span>
    <button type="button" data-trace title="Record waveforms. Wire colors follow live samples even when recording is off."></button>`;
  toolbar.append(actions);
  const toggle = doc.createElement('button');
  toggle.type = 'button';
  toggle.className = 'schematic-toggle';
  toggle.setAttribute('role', 'switch');
  toggle.setAttribute('aria-label', 'Group outlines');
  toggle.innerHTML = '<span class="schematic-track"></span><span><span class="full-label">Group </span>outlines</span>';
  const heading = panel.querySelector('.panel-header-row #componentGraphTitle');
  if (heading) heading.after(toggle);
  else toolbar.append(toggle);
  const scale = actions.querySelector<HTMLElement>('[data-scale]')!;
  const trace = actions.querySelector<HTMLButtonElement>('[data-trace]')!;
  const footer = doc.createElement('div');
  footer.className = 'schematic-probe';
  footer.innerHTML = `<strong data-name></strong><output data-value></output><span data-info></span>
    <button type="button" data-center>Center</button><button type="button" data-open>Open module</button>
    <button type="button" data-clear aria-label="Clear selection">Clear</button>
    <button type="button" data-source>Source</button>
    <button type="button" data-locate>Show in hierarchy</button>
    <div class="schematic-key" role="group" aria-label="Outline layers">
      <button type="button" data-outline="system">System component</button>
      <button type="button" data-outline="micro">Microarchitecture</button>
    </div>`;
  surface.after(footer);
  const label = footer.querySelector<HTMLElement>('[data-name]')!;
  const info = footer.querySelector<HTMLElement>('[data-info]')!;
  const value = footer.querySelector<HTMLOutputElement>('[data-value]')!;
  const center = footer.querySelector<HTMLButtonElement>('[data-center]')!;
  const open = footer.querySelector<HTMLButtonElement>('[data-open]')!;
  const clear = footer.querySelector<HTMLButtonElement>('[data-clear]')!;

  const source = footer.querySelector<HTMLButtonElement>('[data-source]')!;
  const locate = footer.querySelector<HTMLButtonElement>('[data-locate]')!;
  const overview = attachSchematicOverview(surface, board, outlines, viewport, repaint, abort.signal);
  const size = () => ({ width: surface.clientWidth, height: surface.clientHeight });
  footer.querySelector<HTMLElement>('.schematic-key')!.title =
    'Amber marks show groups with recent activity sampled from the running hardware.';
  const switches = footer.querySelectorAll<HTMLButtonElement>('[data-outline]');
  function syncOutlines() {
    toggle.setAttribute('aria-checked', String(outlines.system || outlines.micro));
    for (const button of switches) {
      const key = button.dataset.outline as keyof OutlineLayers;
      button.setAttribute('aria-pressed', String(outlines[key]));
    }
  }
  toggle.addEventListener('click', () => {
    outlines.system = outlines.micro = !(outlines.system || outlines.micro);
    syncOutlines();
    repaint();
  }, options);
  for (const button of switches) button.addEventListener('click', () => {
    const key = button.dataset.outline as keyof OutlineLayers;
    outlines[key] = !outlines[key];
    syncOutlines();
    repaint();
  }, options);
  syncOutlines();

  const symbols = new Map<string, RenderSymbol>();
  for (const group of board.groups.values()) {
    const node = model.nodes.get(group.id);
    if (!node) continue;
    symbols.set(group.id, {
      id: group.boxId, type: 'component', label: node.name, path: node.path, componentId: node.id
    });
  }
  const targets: Target[] = [...symbols.values(), ...list.nets];
  function names(target: Target) {
    const group = board.groups.get(ownerOf(target) || '');
    const node = group && model.nodes.get(group.id);
    return [title(target), target.liveName, target.type === 'net'
      ? node?.path + '.' + target.signalName : node?.path, target.type !== 'net' && group?.label]
      .filter((s): s is string => !!s);
  }
  // Avoid mounting thousands of options on a large system. Search itself
  // is always over the complete design, including qualified signal names.
  function suggest() {
    const query = input.value.trim().toLowerCase();
    const shown = new Set<string>();
    suggestions.replaceChildren();
    for (const target of targets) {
      const name = names(target).find(n => n.toLowerCase().includes(query));
      if (!name || shown.has(name)) continue;
      const entry = doc.createElement('option');
      entry.value = name;
      suggestions.append(entry);
      shown.add(name);
      if (shown.size >= 80) break;
    }
  }
  input.addEventListener('focus', suggest, options);
  const modules = doc.createElement('select');
  modules.className = 'schematic-modules';
  modules.setAttribute('aria-label', 'Open child module');
  search.after(modules);
  let focusId = '';
  function showFocus(group: SchematicGroup) {
    focusId = group.id;
    const path = model.nodes.get(focusId)?.path || 'top';
    canvas.setAttribute('aria-label', 'Schematic for ' + path + '. Arrow keys pan. Plus and minus zoom. F fits the design. Zero resets.');
    modules.hidden = !group.children.length;
    modules.innerHTML = '<option value="" disabled selected>Modules</option>';
    for (const child of group.children) {
      const option = doc.createElement('option');
      option.value = child.id;
      option.textContent = model.nodes.get(child.id)?.name || child.label;
      modules.append(option);
    }
  }
  modules.addEventListener('change', () => {
    const child = symbols.get(modules.value);
    if (child) choose(child, true);
  }, options);
  let selected: Target | undefined;
  let ready = false;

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
    if (!board.root.bounds || !(list.nets.length || list.symbols.length)) {
      status.textContent = 'No schematic elements for this module.';
      return;
    }
    ready = true;
    fitButton.disabled = findButton.disabled = input.disabled = false;
    status.remove();
  }
  let lastFit: GraphViewport | undefined;
  let fitted = board.root;
  const homeView = (width: number, height: number) => overview.fit(board.root, width, height);
  function fit(group = board.root) {
    const { width, height } = size();
    fitted = group;
    lastFit = overview.fit(group, width, height);
    Object.assign(viewport, lastFit);
  }
  function refit(): boolean {
    if (!lastFit || lastFit.x !== viewport.x || lastFit.y !== viewport.y || lastFit.scale !== viewport.scale) return false;
    fit(fitted);
    return true;
  }
  function centerOn(target: Target, showContext = false) {
    const group = board.groups.get((target as RenderSymbol).componentId || '');
    if (group) return fit(group);
    const { width, height } = size();
    // A system link on a phone should show the surrounding logic as well
    // as the selected bus. Manual searches can still zoom all the way in.
    const scope = board.groups.get(ownerOf(target) || '')?.local;
    const drive = scope?.wires.find(w => w.netId === target.id && w.kind === 'assign-target');
    const op = drive && scope?.byId.get(drive.sourceId!) as RenderSymbol | undefined;
    const cx = op ? (op.x! + target.x!) / 2 : target.x || 0;
    const span = Math.max(showContext ? 420 : 1, target.width || 1,
      op ? Math.abs(op.x! - target.x!) + op.width! + 80 : 0);
    // The first straight segment may run between distant modules. Keep
    // enough of it visible to select directly after finding a net.
    const straight = scope?.wires.find(w => w.netId === target.id && w.bendPoints?.length === 2)?.bendPoints;
    const edgeScale = straight ? Math.min((width - 72) / Math.max(1, Math.abs(straight[1].x - straight[0].x)),
      (height - 72) / Math.max(1, Math.abs(straight[1].y - straight[0].y))) : 1.25;
    viewport.scale = Math.max(.55, Math.min(1.25, (width - 36) / span, edgeScale));
    viewport.x = width / 2 - cx * viewport.scale;
    viewport.y = height / 2 - (target.y || 0) * viewport.scale;
  }
  // Wait for real route coordinates before centering a system overview link.
  // Consume the request only once, so later polls never move the viewport.
  function centerOnOpen() {
    if (!ready) return;
    const group = currentGroup();
    const c = state.components;
    const signal = c.graphHighlightedSignal;
    if (focusId !== group.id || c.graphCenterId === group.id) {
      showFocus(group);
      if (signal?.ownerId !== group.id || c.graphCenterId) {
        input.value = '';
        fit(group);
      }
      c.graphCenterId = null;
    }
    if (!signal?.centerOnOpen) return;
    delete signal.centerOnOpen;
    const target = group.local.nets.find(net => net.signalName === signal.signalName)
      || group.local.nets.find(net => net.liveName && net.liveName === signal.liveName);
    if (!target) return;
    input.value = title(target);
    centerOn(target, true);
  }
  function choose(target?: Target, drill = false) {
    const c = state.components;
    c.graphLastTap = null;
    c.graphHighlightedSignal = target?.type === 'net'
      ? { signalName: target.signalName || null, liveName: target.liveName || null, ownerId: ownerOf(target) } : null;
    if (target) c.selectedNodeId = ownerOf(target) || c.selectedNodeId;
    if (target?.type === 'net' && c.selectedNodeId) c.graphFocusId = c.selectedNodeId;
    c.graphSelectedId = null;
    if (target && 'componentId' in target && target.componentId) {
      c.selectedNodeId = target.componentId;
      c.graphSelectedId = target.componentId;
      if (drill) {
        c.graphFocusId = c.graphCenterId = target.componentId;
        c.graphShowChildren = true;
      }
    }
    if (target && !drill) centerOn(target);
    if (!target) input.value = '';
    select();
  }

  const driven = new Set(list.wires.filter(w => w.kind === 'assign-target').map(w => w.netId));
  function find() {
    const query = input.value.trim().toLowerCase();
    if (!query) return choose();
    const matches = targets.filter(n => names(n).some(s => s.toLowerCase().includes(query)));
    const exact = matches.filter(n => names(n).some(s => s.toLowerCase() === query));
    const results = exact.length ? exact : matches;
    const owner = currentGroup().id;
    const rank = (n: Target) => Number(ownerOf(n) === owner) * 2 + Number(driven.has(n.id));
    results.sort((a, b) => rank(b) - rank(a));
    if (!matches.length) {
      input.setCustomValidity('No matching signal or module in this view.');
      input.reportValidity();
      return;
    }
    const i = selected ? results.indexOf(selected) : -1;
    choose(results[(i + 1) % results.length]);
  }

  // Some boards expose only device counters. Their outlines and minimap
  // still need refreshing when none of the individual wires changed.
  let palette: ThemePalette | undefined;
  function refreshValue() {
    const activity = state.components.activity;
    if (palette) overview.render(palette, selectedGroup().id, activity);
    if (!selected) {
      const changed = activity?.active;
      const packageOnly = changed?.size === 1 && changed.has(board.root.path);
      const message = packageOnly ? 'Package activity' : 'Live samples';
      const hint = message + ' · Select a wire or open a module';
      if (info.textContent !== hint) info.textContent = hint;
    }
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

  function render(theme: ThemePalette) {
    palette = theme;
    const selectedId = state.components.graphSelectedId;
    const signal = state.components.graphHighlightedSignal;
    const group = board.groups.get(signal?.ownerId || '') || currentGroup();
    const target = signal
      ? group.local.nets.find(n => !!n.signalName && n.signalName === signal.signalName)
        || group.local.nets.find(n => !!n.liveName && n.liveName === signal.liveName)
        || group.local.nets.find(n => n.selected)
      : selectedId ? symbols.get(selectedId) : undefined;
    const zoom = viewport.scale / homeView(surface!.clientWidth, surface!.clientHeight).scale;
    const percent = zoom >= 10 ? zoom.toFixed(1) + '×' : Math.round(zoom * 100) + '%';
    if (scale.textContent !== percent) scale.textContent = percent;
    if (selected !== target || !label.textContent) {
      selected = target;
      const isNet = target?.type === 'net';
      const bits = (target as RenderNet | undefined)?.signalWidth || 1;
      label.textContent = target ? title(target) : list.symbols.length + ' symbols · ' + list.nets.length + ' nets';
      label.title = label.textContent;
      if (target) info.textContent = isNet
        ? bits + (bits === 1 ? ' bit' : ' bits') : 'Module';

      value.hidden = !isNet;
      center.hidden = clear.hidden = !target;
    }
    const opened = !target || target.type === 'net' || (target as RenderSymbol).componentId === currentGroup().id;
    if (open.hidden !== opened) open.hidden = opened;
    refreshValue();
    const owner = selectedGroup();
    const hide = !hasHierarchySource(state, model.nodes.get(owner.id) || null);
    if (source.hidden !== hide) source.hidden = hide;

  }

  // Repaint the same routes when the shell switches light/dark mode.
  doc.getElementById('themeSelect')?.addEventListener('change', repaint, options);
  doc.getElementById('componentGraphTab')?.addEventListener('schematic-probe', event => {
    const net = list.nets.find(n => n.id === (event as CustomEvent<string>).detail);
    if (!net || !ready) return;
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
    suggest();
    input.setCustomValidity('');
    if (!input.value) choose();
    // A datalist selection is an atomic replacement, independent of Enter.
    else if ((event as InputEvent).inputType === 'insertReplacementText') submitQuery();
  }, options);
  function navigate(type: 'hierarchy-open' | 'hierarchy-source') {
    canvas.dispatchEvent(new CustomEvent(type, {
      bubbles: true, composed: true, detail: { nodeId: selectedGroup().id, signalName: selected?.signalName }
    }));
  }
  source.addEventListener('click', () => navigate('hierarchy-source'), options);
  locate.addEventListener('click', () => navigate('hierarchy-open'), options);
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
    render, refreshValue, layoutReady, layoutError, refit, centerOnOpen, homeView, hitGroup: overview.hitGroup,
    destroy() {
      abort.abort();
      panel.classList.remove('schematic-ready');
      overview.destroy();
      for (const element of [toggle, search, modules, footer, actions, status]) element.remove();
    }
  };
}
