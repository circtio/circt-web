import type { SchematicBoard } from '../lib/schematic_board';
import type { GraphViewport, RenderList, RenderSymbol, ThemePalette } from '@circt/visualizer';

const cache = new WeakMap<RenderList, { key: string; visible: RenderList }>();

/** Cull just the drawing work. The retained elements are references to the
 * original routed scene, so sampling and wire selection need no new layout. */
export function visibleSchematic(list: RenderList, view: GraphViewport, width: number, height: number) {
  const { x, y, scale } = view;
  const key = [x, y, scale, width, height].join('/');
  const last = cache.get(list);
  if (last?.key === key) return last.visible;
  const left = (-x - 10) / scale, right = (width - x + 10) / scale;
  const top = (-y - 10) / scale, bottom = (height - y + 10) / scale;
  const intersects = (part: RenderSymbol) => {
    const w = (part.width ?? 150) / 2, h = (part.height ?? 64) / 2;
    return part.x! + w >= left && part.x! - w <= right && part.y! + h >= top && part.y! - h <= bottom;
  };
  const visible = {
    ...list, symbols: list.symbols.filter(intersects), pins: list.pins.filter(intersects), nets: list.nets.filter(intersects),
    wires: list.wires.filter(w => {
      const points = w.bendPoints;
      if (!points) return true;
      for (let i = 1; i < points.length; i++) {
        const a = points[i - 1], b = points[i];
        if (Math.max(a.x, b.x) >= left && Math.min(a.x, b.x) <= right &&
            Math.max(a.y, b.y) >= top && Math.min(a.y, b.y) <= bottom) return true;
      }
      return false;
    })
  };
  cache.set(list, { key, visible });
  return visible;
}

// At overview scale a line often spans less than one screen pixel. Draw
// orthogonal segments directly instead of tessellating tens of thousands of
// subpixel quads on a software WebGL device.
function drawRoutes(
  ctx: CanvasRenderingContext2D, list: RenderList, view: GraphViewport,
  theme: ThemePalette, mode: 'base' | 'live' | 'all'
) {
  ctx.save();
  ctx.translate(view.x, view.y);
  ctx.scale(view.scale, view.scale);
  const px = 1 / view.scale;
  const base = mode === 'base', live = mode === 'live';
  const traces: RenderList['wires'][] = [[], [], [], []];
  for (const w of list.wires) {
    const i = base ? 0 : w.selected ? 3 : w.toggled ? 2 : w.active ? 1 : 0;
    if (!live || i) traces[i].push(w);
  }
  const styles = [theme.wire, theme.wireActive, theme.wireToggle, theme.selected];
  for (const [i, wires] of traces.entries()) {
    ctx.fillStyle = styles[i];
    ctx.globalAlpha = i ? .95 : .56;
    const thickness = px * (i === 3 ? 2 : i ? 1.1 : base ? 1 : .62);
    for (const wire of wires) {
      const points = wire.bendPoints || [];
      for (let j = 1; j < points.length; j++) {
        const a = points[j - 1], b = points[j];
        if (a.y === b.y) ctx.fillRect(a.x, a.y - thickness / 2, b.x - a.x, thickness);
        else ctx.fillRect(a.x - thickness / 2, a.y, thickness, b.y - a.y);
      }
    }
  }
  ctx.globalAlpha = .93;
  function draw(part: RenderSymbol, color: string) {
    const w = Math.max(px, part.width || 0), h = Math.max(px * .6, part.height || 0);
    ctx.fillStyle = color;
    ctx.fillRect(part.x! - w / 2, part.y! - h / 2, w, h);
  }
  if (!live) for (const s of list.symbols) draw(s, s.type === 'io' ? theme.ioBorder : s.type === 'op'
    ? theme.opBorder || theme.wireToggle : theme.componentBorder);
  for (const entries of [list.nets, list.pins]) for (const n of entries) {
    if (live && !n.selected && !n.active && !n.toggled) continue;
    const normal = n.type === 'pin' ? theme.pinBorder : theme.netBorder;
    draw(n, base ? normal : n.selected ? theme.selected : n.toggled ? theme.wireToggle : n.active ? theme.wireActive : normal);
  }
  ctx.restore();
}

const drawings = new WeakMap<SchematicBoard, { image: HTMLCanvasElement; color: string; live: RenderList }>();

/** Cache only immutable geometry in the full-board view. The simulator's
 * sampled connections and the selected scope stay independently live. */
export function drawDenseOverview(
  ctx: CanvasRenderingContext2D, board: SchematicBoard, view: GraphViewport, theme: ThemePalette,
  width: number, height: number
) {
  const { list, root } = board;
  const { right, bottom } = root.bounds!;
  const scale = Math.min(2400 / right, 1500 / bottom);
  if (view.scale > scale * 1.3 || list.wires.length < 10000) {
    drawRoutes(ctx, visibleSchematic(list, view, width, height), view, theme, 'all');
    return;
  }
  let cached = drawings.get(board);
  if (!cached || cached.color !== theme.wire) {
    const image = ctx.canvas.ownerDocument.createElement('canvas');
    image.width = Math.ceil(right * scale);
    image.height = Math.ceil(bottom * scale);
    const background = image.getContext('2d');
    if (!background) return drawRoutes(ctx, list, view, theme, 'all');
    drawRoutes(background, list, { x: 0, y: 0, scale }, theme, 'base');
    const live = {
      ...list, symbols: [], nets: list.nets.filter(n => n.liveName), pins: list.pins.filter(p => p.liveName),
      wires: list.wires.filter(w => w.liveName)
    };
    cached = { image, live, color: theme.wire };
    drawings.set(board, cached);
  }
  const k = view.scale / scale;
  ctx.drawImage(cached.image, view.x, view.y, cached.image.width * k, cached.image.height * k);
  drawRoutes(ctx, cached.live, view, theme, 'live');
  const scope = board.groups.get(board.highlightedScope || '');
  if (scope) drawRoutes(ctx, scope.local, view, theme, 'live');
}
