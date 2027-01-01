import { fitViewport, type GraphViewport, type RenderSymbol, type ThemePalette } from '@circt/visualizer';
import type { SchematicBoard, SchematicGroup } from '../lib/schematic_board';
import type { ExplorerComponentsState } from '../lib/types';

export interface OutlineLayers {
  system: boolean;
  micro: boolean;
}

interface Label {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
  color: string;
  text: string;
  priority: number;
}

const overlaps = (a: Label, b: Label) =>
  a.x < b.x + b.w + 3 && a.x + a.w + 3 > b.x && a.y < b.y + b.h + 1 && a.y + a.h + 1 > b.y;

function drawGroups(ctx: CanvasRenderingContext2D, board: SchematicBoard, layers: OutlineLayers,
  view: GraphViewport, theme: ThemePalette, selected: string, w: number, h: number, mini: HTMLCanvasElement,
  changes?: ReadonlySet<string>) {
  const ancestors = new Set<string>();
  let group = board.groups.get(selected);
  while (group) {
    ancestors.add(group.id);
    group = group.parentId ? board.groups.get(group.parentId) : undefined;
  }
  const labels: Label[] = [];
  const visible: Label[] = [];
  const hasSystems = board.root.children.some(child => child.level === 'system');
  const miniLeft = w - mini.offsetWidth - 18, miniBottom = mini.offsetHeight + 18;
  ctx.font = '600 11px Geist, system-ui, sans-serif';
  ctx.textBaseline = 'middle';
  for (const g of board.groups.values()) {
    if (!g.bounds || !layers[g.level]) continue;
    // During a physical reset, pad activity may be the only observation.
    // Mark the package boundary without assigning that work to any core.
    const packageOnly = g === board.root && hasSystems;
    const changed = changes?.has(g.path);
    if (packageOnly && (!changed || changes!.size !== 1)) continue;
    const micro = g.level === 'micro';
    const active = g.id === selected;
    const highlight = ancestors.has(g.id) && g !== board.root;
    const color = highlight && micro ? theme.wireToggle : micro ? theme.wireActive : theme.componentBorder;
    const x = view.x + g.bounds.left * view.scale, y = view.y + g.bounds.top * view.scale;
    const width = (g.bounds.right - g.bounds.left) * view.scale;
    const height = (g.bounds.bottom - g.bounds.top) * view.scale;
    if (x > w || y > h || x + width < 0 || y + height < 0 ||
        width < (highlight ? 8 : 22) || height < (highlight ? 7 : 11)) continue;
    if (packageOnly) {
      ctx.fillStyle = theme.wireToggle;
      ctx.globalAlpha = 1;
      ctx.fillRect(x + width - 26, y + 2, 20, 3);
      continue;
    }
    ctx.strokeStyle = color;
    ctx.lineWidth = active ? 1.9 : micro ? 1.1 : 1.5;
    ctx.globalAlpha = active ? 1 : micro && !highlight ? .64 : .88;
    ctx.setLineDash(micro && !active ? [4, 3] : []);
    ctx.beginPath();
    ctx.roundRect(x, y, width, height, Math.min(8, height / 5));
    ctx.stroke();
    // Keep the grouping colors, selection and label hit boxes stable. A
    // short amber segment marks a recently sampled change in this scope.
    if (changed) {
      ctx.fillStyle = theme.wireToggle;
      ctx.globalAlpha = 1;
      ctx.fillRect(x + width - Math.min(26, width - 2), y + 2, Math.min(20, width - 6), 3);
    }
    if ((!active && y < -7) || y > h - 18 || width < 34 || height < 15) continue;
    const text = g.label;
    const lw = Math.ceil(ctx.measureText(text).width) + 14;
    const lx = Math.max(7, x + 7), ly = Math.max(7, y - 5);
    if (lx + lw > Math.min(x + width - 2, w) || (ly < miniBottom && lx + lw > miniLeft)) continue;
    labels.push({
      id: g.id, x: lx, y: ly, w: lw, h: 17, color, text,
      priority: active ? 4 : highlight ? 3 : !micro ? 2 : g.children.length ? 1 : 0
    });
  }
  ctx.setLineDash([]);
  ctx.globalAlpha = 1;
  ctx.lineWidth = 1;
  for (const label of labels.sort((a, b) => b.priority - a.priority)) {
    if (visible.some(other => overlaps(label, other))) continue;
    visible.push(label);
    const { x, y, w, h, color, text } = label;
    ctx.fillStyle = theme.surface || theme.componentBg;
    ctx.strokeStyle = color;
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, 3);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = color;
    ctx.fillText(text, x + 7, y + h / 2);
  }
  return visible;
}

/** Independent, non-intercepting layer above both renderer backends. Only
 * the region badges take clicks. Routing and signal samples never change. */
export function attachSchematicOverview(
  surface: HTMLElement, board: SchematicBoard, layers: OutlineLayers,
  viewport: GraphViewport, repaint: () => void, signal: AbortSignal
) {
  const doc = surface.ownerDocument;
  const overlay = doc.createElement('canvas');
  overlay.dataset.schematicLayer = 'outlines';
  overlay.setAttribute('aria-hidden', 'true');
  const mini = doc.createElement('canvas');
  mini.dataset.schematicLayer = 'overview';
  mini.setAttribute('aria-label', 'Schematic minimap. Click or drag to move across the board.');
  mini.title = 'Click or drag to center this part of the schematic';
  const map = mini.getContext('2d'), ctx = overlay.getContext('2d');
  const background = doc.createElement('canvas');
  surface.append(overlay, mini);
  let lastKey = '', lastMap = '';
  let current: ExplorerComponentsState['activity'];
  const paths = new Map(Array.from(board.groups.values(), group => [group.path, group]));
  let view: GraphViewport | undefined;
  let labels: Label[] = [];

  function drawMap(theme: ThemePalette, selected: string, width: number, height: number) {
    const bounds = board.root.bounds;
    const area = background.getContext('2d');
    if (!bounds || !map || !area) return;
    const w = mini.clientWidth, h = mini.clientHeight;
    if (!w || !h) return;
    const key = [w, h, theme.surface, layers.system, layers.micro].join('/');
    if (key !== lastMap || !view) {
      lastMap = key;
      mini.width = background.width = w * 2;
      mini.height = background.height = h * 2;
      view = fitViewport(bounds, w, h, 4);
      const { x, y, scale } = view;
      area.setTransform(2, 0, 0, 2, 0, 0);
      for (const group of board.groups.values()) {
        const b = group.bounds;
        if (!b) continue;
        const rw = (b.right - b.left) * scale, rh = (b.bottom - b.top) * scale;
        area.fillStyle = theme.netBorder;
        area.globalAlpha = .72;
        if (rw < 1 || rh < 1) {
          area.fillRect(x + b.left * scale, y + b.top * scale, Math.max(.5, rw), Math.max(.5, rh));
          continue;
        }
        for (const n of [...group.local.nets, ...group.local.symbols]) {
          if (n.type === 'component' && 'componentId' in n && n.componentId && board.groups.has(n.componentId)) continue;
          const sw = Math.max(1.2, (n.width || 0) * scale), sh = Math.max(.8, (n.height || 0) * scale);
          area.fillRect(x + (n.x || 0) * scale - sw / 2, y + (n.y || 0) * scale - sh / 2, sw, sh);
        }
        if (!layers[group.level] || group === board.root || rw < 4 || rh < 4) continue;
        area.globalAlpha = .84;
        area.lineWidth = .7;
        area.strokeStyle = group.level === 'system' ? theme.componentBorder : theme.wireActive;
        area.strokeRect(x + b.left * scale, y + b.top * scale, rw, rh);
      }
    }
    map.setTransform(2, 0, 0, 2, 0, 0);
    map.clearRect(0, 0, w, h);
    map.drawImage(background, 0, 0, w, h);
    if (current) {
      map.fillStyle = theme.wireToggle;
      for (const path of current.active) {
        const group = paths.get(path);
        const b = group?.bounds;
        if (!group || !b || !layers[group.level]) continue;
        if (group === board.root && current.active.size !== 1) continue;
        map.fillRect(view.x + b.right * view.scale - 3, view.y + b.top * view.scale, 3, 3);
      }
    }
    const focus = board.groups.get(selected);
    if (focus && focus !== board.root && focus.bounds && layers[focus.level]) {
      const b = focus.bounds;
      map.strokeStyle = theme.wireToggle;
      map.strokeRect(view.x + b.left * view.scale, view.y + b.top * view.scale,
        Math.max(2, (b.right - b.left) * view.scale), Math.max(2, (b.bottom - b.top) * view.scale));
    }
    const ratio = view.scale / viewport.scale;
    const lx = view.x - viewport.x * ratio, ty = view.y - viewport.y * ratio;
    const left = Math.min(w - 5, Math.max(1, lx)), top = Math.min(h - 5, Math.max(1, ty));
    const box = [left, top, Math.max(4, Math.min(w - 1, lx + width * ratio) - left),
      Math.max(4, Math.min(h - 1, ty + height * ratio) - top)] as const;
    map.fillStyle = theme.selected + '24';
    map.strokeStyle = theme.selected;
    map.lineWidth = 1.4;
    map.fillRect(...box);
    map.strokeRect(...box);
  }

  function pan(event: PointerEvent) {
    if (!view) return;
    const rect = mini.getBoundingClientRect();
    const x = (event.clientX - rect.left - mini.clientLeft - view.x) / view.scale;
    const y = (event.clientY - rect.top - mini.clientTop - view.y) / view.scale;
    viewport.x = surface.clientWidth / 2 - x * viewport.scale;
    viewport.y = surface.clientHeight / 2 - y * viewport.scale;
    repaint();
  }
  mini.addEventListener('pointerdown', event => {
    mini.setPointerCapture(event.pointerId);
    pan(event);
  }, { signal });
  mini.addEventListener('pointermove', event => {
    if (mini.hasPointerCapture(event.pointerId)) pan(event);
  }, { signal });

  return {
    render(theme: ThemePalette, selected: string, activity?: ExplorerComponentsState['activity']) {
      if (!ctx || !board.root.bounds) return;
      const width = surface.clientWidth, height = surface.clientHeight;
      const ratio = Math.min(2, globalThis.devicePixelRatio || 1);
      const key = [width, height, ratio, viewport.x, viewport.y, viewport.scale, selected,
        theme.surface, layers.system, layers.micro, activity?.revision].join('/');
      if (key === lastKey && current === activity) return;
      current = activity;
      lastKey = key;
      if (overlay.width !== Math.round(width * ratio)) overlay.width = Math.round(width * ratio);
      if (overlay.height !== Math.round(height * ratio)) overlay.height = Math.round(height * ratio);
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
      ctx.clearRect(0, 0, width, height);
      labels = drawGroups(ctx, board, layers, viewport, theme, selected, width, height, mini, activity?.active);
      drawMap(theme, selected, width, height);
    },
    hitGroup(x: number, y: number): RenderSymbol | undefined {
      const px = viewport.x + x * viewport.scale, py = viewport.y + y * viewport.scale;
      const hit = labels.find(l => px >= l.x && py >= l.y && px <= l.x + l.w && py <= l.y + l.h);
      if (hit) return { id: hit.id, componentId: hit.id, label: hit.text, type: 'component' };
    },
    fit(group: SchematicGroup, width: number, height: number): GraphViewport {
      const space = width / height > 1.55 ? Math.min(width * .22, mini.offsetWidth + 12) : 0;
      return fitViewport(group.bounds ?? null, width - space, Math.max(1, height - 24), 16);
    },
    destroy() { overlay.remove(); mini.remove(); }
  };
}
