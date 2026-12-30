import { schematicVisible } from '../lib/schematic_focus';
import { buildSchematicBoardAsync, updateBoardActivity } from '../lib/schematic_board';
import { loadHierarchySources } from './hierarchy_sources';
import { toBigInt } from '../../../core/lib/numeric_utils';
import { nodeDisplayPath } from '../lib/model_utils';

import {
  buildSpatialIndex, createCanvasRenderer, createWebGLRenderer,
  drawLegend, drawSchematicLabels, getThemePalette, initialViewport, updateRenderActivity,
  type GraphViewport, type RenderList, type SpatialIndex, type ThemePalette
} from '@circt/visualizer';
import { attachSchematicControls } from '../ui/schematic_controls';
import { bindD3Interactions } from '../renderers/interactions';
import { drawDenseOverview, visibleSchematic } from '../renderers/schematic_visibility';
import { layoutStructuralBoard } from '../renderers/schematic_packing';
import { runElkLayout } from '../renderers/elk_layout_adapter';
import { createSchematicRenderWorkerClient } from './schematic_render_worker_client';
import type {
  ComponentModel,
  ComponentNode,
  ExplorerDomRefs,
  ExplorerGraphLike,
  ExplorerStateLike
} from '../lib/types';

const MIN_GRAPH_SCALE = 0.05;
const MAX_GRAPH_SCALE = 8;
const BUTTON_ZOOM_FACTOR = 1.2;
const DEFAULT_GRAPH_VIEWPORT: GraphViewport = Object.freeze({ x: 0, y: 0, scale: 1 });
const SCHEMATIC_LOADING_TEXT = 'Loading schematic...';

interface GraphRuntimeServiceOptions {
  dom: ExplorerDomRefs;
  state: ExplorerStateLike;
  currentComponentGraphFocusNode: () => ComponentNode | null;
  renderComponentTree: () => void;
  renderComponentViews: () => void;
  createSchematicElements: (
    model: ComponentModel,
    focusNode: ComponentNode,
    showChildren: boolean
  ) => unknown[];
  signalLiveValueByName: (liveName: string) => unknown;
  isTraceEnabled?: () => boolean;
}

interface InFlightGraphBuild {
  token: number;
  key: string;
}

interface GraphRenderer {
  render: (renderList: RenderList, viewport: GraphViewport, palette: ThemePalette) => void;
  setCanvasSize?: (pixelWidth: number, pixelHeight: number) => void;
  destroy: () => void;
}

interface GraphInteractions {
  destroy: () => void;
}

interface LocalGraphHandle extends ExplorerGraphLike {
  type: 'd3';
  renderer: GraphRenderer;
  interactions: GraphInteractions;
  canvas: HTMLCanvasElement;
  legendCanvas: HTMLCanvasElement | null;
  labelCanvas?: HTMLCanvasElement;
  pixelRatio?: number;
  controls?: ReturnType<typeof attachSchematicControls>;
  viewport: GraphViewport;
  home?: GraphViewport;
  spatialIndex: SpatialIndex;
  renderList: RenderList;
  workerGeometry?: RenderList;
  denseOverview?: boolean;
  localDrawing?: boolean;
  renderLegendOverlay: (palette: ThemePalette) => void;
  containerCssWidth: number;
  containerCssHeight: number;
  destroy: () => void;
}

interface BuildGraphOptions {
  model: ComponentModel;
  focusNode: ComponentNode;
  showChildren: boolean;
  graphKey: string;
  rerender: () => void;
  token: number;
}

interface RenderPanelOptions {
  node: ComponentNode | null;
  model: ComponentModel | null;
  rerender: () => void;
  signalsOnly?: boolean;
}

interface DescribePanelOptions {
  selectedNode: ComponentNode | null;
  focusNode: ComponentNode | null;
}

interface PanelDescription {
  title: string;
  meta: string;
  focusPath: string;
  topDisabled: boolean;
  upDisabled: boolean;
}

function requireFn(name: string, fn: unknown): void {
  if (typeof fn !== 'function') {
    throw new Error(`createExplorerGraphRuntimeService requires function: ${name}`);
  }
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function toCanvasPixelSize(value: unknown, fallback: unknown): number {
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return Math.max(1, Math.floor(Number(fallback) || 1));
  }
  return Math.max(1, Math.floor(parsed));
}

function overlayPixelRatio(): number {
  return clamp(Number(globalThis.devicePixelRatio) || 1, 1, 2);
}

function hasRenderableGraph(graph: ExplorerGraphLike | null): graph is LocalGraphHandle {
  return !!graph
    && !!graph.renderer
    && typeof graph.renderer.render === 'function';
}

function describeError(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

export function createExplorerGraphRuntimeService({
  dom,
  state,
  currentComponentGraphFocusNode,
  renderComponentTree,
  renderComponentViews,
  createSchematicElements,
  signalLiveValueByName,
  isTraceEnabled = () => false
}: GraphRuntimeServiceOptions) {
  if (!dom || !state) {
    throw new Error('createExplorerGraphRuntimeService requires dom/state');
  }
  requireFn('currentComponentGraphFocusNode', currentComponentGraphFocusNode);
  requireFn('renderComponentTree', renderComponentTree);
  requireFn('renderComponentViews', renderComponentViews);
  requireFn('createSchematicElements', createSchematicElements);
  requireFn('signalLiveValueByName', signalLiveValueByName);

  const outlines = { system: true, micro: true };
  let viewport: GraphViewport = { ...DEFAULT_GRAPH_VIEWPORT };
  let graphBuildVersion = 0;
  let graphBuildInFlight: InFlightGraphBuild | null = null;
  let renderWorkerFailed = false;
  let lastCycle = 0;

  function toCssPixelSize(value: unknown, fallback: number): number {
    const numeric = Number(value);
    if (Number.isFinite(numeric) && numeric > 0) {
      return Math.max(1, Math.round(numeric));
    }
    return Math.max(1, Math.round(fallback || 1));
  }

  function syncGraphCanvasSize(graph: LocalGraphHandle): boolean {
    if (!graph?.canvas) {
      return false;
    }

    const fallbackCssWidth = Number((graph.canvas as unknown as { clientWidth?: unknown }).clientWidth) || 800;
    const fallbackCssHeight = Number((graph.canvas as unknown as { clientHeight?: unknown }).clientHeight) || 600;
    const cssWidth = toCssPixelSize(dom.componentVisual?.clientWidth, fallbackCssWidth);
    const cssHeight = toCssPixelSize(dom.componentVisual?.clientHeight, fallbackCssHeight);
    const prevCssWidth = Number(graph.containerCssWidth) || graph.canvas.width;
    const prevCssHeight = Number(graph.containerCssHeight) || graph.canvas.height;
    const ratio = overlayPixelRatio();
    if (Math.abs(cssWidth - prevCssWidth) < 2 && Math.abs(cssHeight - prevCssHeight) < 2 && (graph.pixelRatio || 1) === ratio) {
      return false;
    }
    graph.pixelRatio = ratio;
    // Keep the same part of the design centered across rotation, sidebar
    // changes and dashboard resizing. Recalculate home for the new aspect.
    if (graph.home) {
      const home = graph.home;
      graph.home = graph.controls?.homeView(cssWidth, cssHeight)
        ?? initialViewport(graph.renderList, cssWidth, cssHeight);
      if (home.scale === viewport.scale && home.x === viewport.x && home.y === viewport.y) {
        Object.assign(viewport, graph.home);
      } else if (!graph.controls?.refit()) {
        viewport.x += (cssWidth - prevCssWidth) / 2;
        viewport.y += (cssHeight - prevCssHeight) / 2;
      }
    }
    graph.containerCssWidth = cssWidth;
    graph.containerCssHeight = cssHeight;
    const targetWidth = toCanvasPixelSize(cssWidth, cssWidth);
    const targetHeight = toCanvasPixelSize(cssHeight, cssHeight);
    let resized = false;

    const cssWidthPx = `${cssWidth}px`;
    const cssHeightPx = `${cssHeight}px`;
    if (graph.canvas.style && graph.canvas.style.width !== cssWidthPx) {
      graph.canvas.style.width = cssWidthPx;
      resized = true;
    }
    if (graph.canvas.style && graph.canvas.style.height !== cssHeightPx) {
      graph.canvas.style.height = cssHeightPx;
      resized = true;
    }

    if (!graph.renderer.setCanvasSize && (graph.canvas.width !== targetWidth || graph.canvas.height !== targetHeight)) {
      graph.canvas.width = targetWidth;
      graph.canvas.height = targetHeight;
      resized = true;
    }

    for (const layer of [graph.legendCanvas, graph.labelCanvas]) {
      if (!layer) continue;
      if (layer.style && (layer.style.width !== cssWidthPx || layer.style.height !== cssHeightPx)) {
        layer.style.width = cssWidthPx;
        layer.style.height = cssHeightPx;
        resized = true;
      }
      const width = Math.round(targetWidth * ratio), height = Math.round(targetHeight * ratio);
      if (layer.width !== width || layer.height !== height) {
        layer.width = width;
        layer.height = height;
        resized = true;
      }
    }

    if (resized && typeof graph.renderer.setCanvasSize === 'function') {
      graph.renderer.setCanvasSize(targetWidth, targetHeight);
    }

    return resized;
  }

  function yieldToBrowser(): Promise<void> {
    return new Promise<void>((resolve) => {
      const scheduleTimeout = () => {
        if (typeof globalThis.setTimeout === 'function') {
          globalThis.setTimeout(resolve, 0);
          return;
        }
        resolve();
      };
      if (typeof globalThis.requestAnimationFrame === 'function') {
        globalThis.requestAnimationFrame(() => {
          scheduleTimeout();
        });
        return;
      }
      scheduleTimeout();
    });
  }

  function isBuildCurrent(token: number, key: string): boolean {
    return (
      graphBuildVersion === token
      && !!graphBuildInFlight
      && graphBuildInFlight.token === token
      && graphBuildInFlight.key === key
    );
  }

  function clearBuildInFlightIfCurrent(token: number, key: string): void {
    if (isBuildCurrent(token, key)) {
      graphBuildInFlight = null;
    }
  }

  function renderGraphWithViewport(graph: LocalGraphHandle): boolean {
    // An ELK result or an input event can arrive after the user leaves.
    if (!schematicVisible(state, dom) || !hasRenderableGraph(graph)) {
      return false;
    }
    syncGraphCanvasSize(graph);
    const palette = getThemePalette(state.theme === 'original' ? 'light' : 'dark');
    // ELK positions every provisional element at the origin. Posting those
    // frames can leave a slow worker drawing a pile of blocks after routing.
    if (state.components.graphLayoutEngine === 'loading') {
      graph.controls?.render(palette);
      return false;
    }
    graph.controls?.centerOnOpen();
    const dense = !!graph.board && !!graph.labelCanvas && graph.renderList.wires.length > 2500 && viewport.scale < .18;
    if (dense !== !!graph.denseOverview) {
      graph.denseOverview = dense;
      graph.canvas.style.opacity = dense ? '0' : '';
    }
    if (!dense) {
      const drawing = graph.localDrawing ? visibleSchematic(graph.renderList, viewport,
        graph.containerCssWidth, graph.containerCssHeight) : graph.workerGeometry ?? graph.renderList;
      graph.renderer.render(drawing, viewport, palette);
    }
    if (typeof graph.renderLegendOverlay === 'function') {
      graph.renderLegendOverlay(palette);
    }
    graph.controls?.render(palette);
    return true;
  }

  function zoomComponentGraphByFactor(factor = 1): boolean {
    const graph = state.components.graph;
    if (!graph || !('canvas' in graph) || !graph.canvas || !viewport) {
      return false;
    }
    if (graph.viewport && graph.viewport !== viewport) {
      viewport = graph.viewport;
    }

    const prevScale = Number.isFinite(viewport.scale) ? viewport.scale : 1;
    const home = (graph as LocalGraphHandle).home?.scale ?? MIN_GRAPH_SCALE;
    const nextScale = clamp(prevScale * Number(factor || 1), Math.min(prevScale, MIN_GRAPH_SCALE, home), MAX_GRAPH_SCALE);
    if (!Number.isFinite(nextScale) || Math.abs(nextScale - prevScale) < 1e-6) {
      return false;
    }

    const rect = typeof graph.canvas.getBoundingClientRect === 'function'
      ? graph.canvas.getBoundingClientRect()
      : null;
    const centerX = (Number(rect?.width) > 0 ? Number(rect?.width) : Number(graph.canvas.width) || 800) * 0.5;
    const centerY = (Number(rect?.height) > 0 ? Number(rect?.height) : Number(graph.canvas.height) || 600) * 0.5;
    const tx = Number.isFinite(viewport.x) ? viewport.x : 0;
    const ty = Number.isFinite(viewport.y) ? viewport.y : 0;
    const worldX = (centerX - tx) / prevScale;
    const worldY = (centerY - ty) / prevScale;

    viewport.scale = nextScale;
    viewport.x = centerX - worldX * nextScale;
    viewport.y = centerY - worldY * nextScale;
    return hasRenderableGraph(graph) ? renderGraphWithViewport(graph) : false;
  }

  function zoomInComponentGraph(): boolean {
    return zoomComponentGraphByFactor(state.components.graph?.board ? 1.5 : BUTTON_ZOOM_FACTOR);
  }

  function zoomOutComponentGraph(): boolean {
    return zoomComponentGraphByFactor(1 / (state.components.graph?.board ? 1.5 : BUTTON_ZOOM_FACTOR));
  }

  function resetComponentGraphViewport(): boolean {
    const graph = state.components.graph;
    if (!graph || !viewport) {
      return false;
    }
    if (graph.viewport && graph.viewport !== viewport) {
      viewport = graph.viewport;
    }
    Object.assign(viewport, (graph as LocalGraphHandle).home || DEFAULT_GRAPH_VIEWPORT);
    return hasRenderableGraph(graph) ? renderGraphWithViewport(graph) : false;
  }

  function destroyComponentGraph(): void {
    graphBuildVersion += 1;
    graphBuildInFlight = null;
    if (state.components.graph && typeof state.components.graph.destroy === 'function') {
      state.components.graph.destroy();
    }
    state.components.graph = null;
    state.components.graphKey = '';
    state.components.graphSelectedId = null;
    state.components.graphLastTap = null;
    state.components.graphLayoutEngine = 'none';
    state.components.graphElkAvailable = false;
    state.components.graphLiveValues = new Map();

  }

  function shouldContinueBuild(token: number, key: string): boolean {
    if (schematicVisible(state, dom)) return isBuildCurrent(token, key);
    // Let ensureComponentGraph restart a cancelled build when the tab reopens.
    clearBuildInFlightIfCurrent(token, key);
    return false;
  }

  async function buildComponentGraphAsync({
    model,
    focusNode,
    showChildren,
    graphKey,
    rerender,
    token
  }: BuildGraphOptions): Promise<void> {
    try {
      await yieldToBrowser();
      if (!shouldContinueBuild(token, graphKey)) {
        return;
      }

      if (!state.components.schematicBundle && model.rootId) {
        await loadHierarchySources(state);
        if (!shouldContinueBuild(token, graphKey)) return;
      }
      let lastYield = performance.now();
      const resume = async () => {
        if (performance.now() - lastYield > 24) {
          await new Promise<void>(resolve => setTimeout(resolve, 0));
          lastYield = performance.now();
        }
        return shouldContinueBuild(token, graphKey);
      };
      const board = await buildSchematicBoardAsync(model, focusNode, createSchematicElements, showChildren, resume);
      if (!board) return;
      await yieldToBrowser();
      if (!shouldContinueBuild(token, graphKey)) {
        return;
      }

      const renderList = board.list;

      if (!dom.componentVisual || !isBuildCurrent(token, graphKey)) {
        clearBuildInFlightIfCurrent(token, graphKey);
        return;
      }

      dom.componentVisual.innerHTML = '';

      const cssWidth = toCssPixelSize(dom.componentVisual.clientWidth, 800);
      const cssHeight = toCssPixelSize(dom.componentVisual.clientHeight, 600);
      const canvas = document.createElement('canvas');
      canvas.width = toCanvasPixelSize(cssWidth, cssWidth);
      canvas.height = toCanvasPixelSize(cssHeight, cssHeight);
      canvas.style.display = 'block';
      canvas.style.verticalAlign = 'top';
      canvas.style.width = `${cssWidth}px`;
      canvas.style.height = `${cssHeight}px`;
      dom.componentVisual.appendChild(canvas);

      let graphHandle: LocalGraphHandle | null = null;
      // A large structural board already holds its complete routed scene.
      // Reuse those references on the main thread instead of cloning the
      // entire board just to show the handful of visible gates at high zoom.
      const localDrawing = renderList.wires.length > 10000;
      const workerRenderer = renderWorkerFailed || localDrawing ? null : createSchematicRenderWorkerClient({
        canvas,
        documentRef: globalThis.document,
        globalRef: globalThis,
        onFailure: () => {
          if (token !== graphBuildVersion) return;
          renderWorkerFailed = true;
          destroyComponentGraph();
          if (schematicVisible(state, dom)) rerender();
        },
        onBackend: (backend) => {
          if (backend !== 'webgl' && backend !== 'canvas2d') {
            return;
          }
          state.components.graphRenderBackend = backend;
        }
      });
      const webglRenderer = workerRenderer || localDrawing ? null : createWebGLRenderer(canvas);
      const renderer = workerRenderer || webglRenderer || createCanvasRenderer(canvas, { externalOverlay: true });
      if (!renderer) {
        clearBuildInFlightIfCurrent(token, graphKey);
        state.components.graphLayoutEngine = 'error';
        dom.componentVisual.textContent = 'Unable to render component schematic.';
        return;
      }

      state.components.graphRenderBackend = workerRenderer ? 'webgl' : (webglRenderer ? 'webgl' : 'canvas2d');
      // The worker only needs activity bits. Keep exact, potentially wide
      // values and scalable text on the client for both render backends.
      dom.componentVisual.style.position = 'relative';
      const pixelRatio = overlayPixelRatio();
      const addLayer = (name: string) => {
        const layer = document.createElement('canvas');
        layer.width = Math.round(canvas.width * pixelRatio);
        layer.height = Math.round(canvas.height * pixelRatio);
        Object.assign(layer.style, {
          width: canvas.style.width, height: canvas.style.height,
          position: 'absolute', top: '0', left: '0', pointerEvents: 'none', display: 'block'
        });
        layer.setAttribute('data-schematic-layer', name);
        dom.componentVisual!.appendChild(layer);
        return layer;
      };
      const labelCanvas = addLayer('labels');
      const labelCtx = labelCanvas.getContext('2d');
      // The offscreen worker can be a frame behind the label canvas. Paint
      // each net's background with its text so rapidly changing values keep
      // their contrast. Both layers share the nodes positioned by ELK.
      const netRenderer = (workerRenderer || webglRenderer) && labelCtx
        ? createCanvasRenderer(labelCanvas, { externalOverlay: true }) : null;
      const netLayer: RenderList = { ...renderList, symbols: [], pins: [], wires: [] };
      const legendCanvas = addLayer('legend');
      const legendCtx = legendCanvas.getContext('2d');
      let drawnLegend: { width: number; height: number; theme?: string } | undefined;
      const renderLegendOverlay = (palette: ThemePalette) => {
        const ratio = graphHandle?.pixelRatio || pixelRatio;
        const { width, height } = legendCanvas;
        if (labelCtx) {
          labelCtx.setTransform(1, 0, 0, 1, 0, 0);
          if (graphHandle?.denseOverview) {
            labelCtx.clearRect(0, 0, width, height);
            labelCtx.setTransform(ratio, 0, 0, ratio, 0, 0);
            drawDenseOverview(labelCtx, board, viewport, palette, width / ratio, height / ratio);
          } else {
            const visible = visibleSchematic(renderList, viewport, width / ratio, height / ratio);
            if (netRenderer) {
              netLayer.nets = visible.nets;
              netRenderer.render(netLayer, {
                x: viewport.x * ratio, y: viewport.y * ratio, scale: viewport.scale * ratio
              }, palette);
            } else labelCtx.clearRect(0, 0, width, height);
            labelCtx.setTransform(ratio, 0, 0, ratio, 0, 0);
            drawSchematicLabels(labelCtx, visible, viewport, palette, {
              selectedComponentId: state.components.graphSelectedId, pixelRatio: ratio
            });
          }
        }
        const theme = state.theme;
        if (!legendCtx || (drawnLegend?.width === width && drawnLegend.height === height && drawnLegend.theme === theme)) return;
        legendCtx.setTransform(ratio, 0, 0, ratio, 0, 0);
        legendCtx.clearRect(0, 0, width / ratio, height / ratio);
        drawLegend(legendCtx, width / ratio, height / ratio, palette);
        drawnLegend = { width, height, theme };
      };

      await yieldToBrowser();
      if (!shouldContinueBuild(token, graphKey)) {
        netRenderer?.destroy();
        renderer.destroy();
        canvas.remove?.();
        labelCanvas.remove();
        legendCanvas.remove();
        return;
      }

      // The index holds references to the same pins, nets and symbols
      // whose coordinates are updated in place after layout.
      let indexed: RenderList | undefined;
      let parts: SpatialIndex;
      const spatialIndex: SpatialIndex = {
        queryPoint(x, y, tolerance) {
          const group = graphHandle?.controls?.hitGroup(x, y);
          if (group) return group;
          const visible = localDrawing ? visibleSchematic(renderList, viewport, canvas.width, canvas.height) : renderList;
          if (visible !== indexed) {
            parts = buildSpatialIndex(visible);
            indexed = visible;
          }
          return parts.queryPoint(x, y, tolerance);
        }
      };

      const interactions = bindD3Interactions({
        canvas,
        state,
        model,
        spatialIndex,
        signalOwner: id => board.owners.get(id),
        fitScale: () => graphHandle?.home?.scale ?? MIN_GRAPH_SCALE,
        viewport,
        renderComponentTree,
        renderComponentViews,
        requestRender: () => {
          if (graphHandle) {
            renderGraphWithViewport(graphHandle);
          }
        }
      });

      const layout = new AbortController();
      const repaint = () => {
        if (graphHandle && state.components.graph === graphHandle) renderGraphWithViewport(graphHandle);
      };
      const controls = attachSchematicControls({
        canvas, state, model, board, outlines, viewport, repaint,
        select: () => { renderComponentTree(); renderComponentViews(); },
        tracing: isTraceEnabled
      });
      const resize = typeof ResizeObserver === 'function' ? new ResizeObserver(repaint) : null;
      resize?.observe(dom.componentVisual);
      graphHandle = {
        board, controls, localDrawing,
        type: 'd3',
        renderer,
        interactions,
        canvas,
        legendCanvas,
        labelCanvas,
        pixelRatio,
        viewport,
        spatialIndex,
        renderList,
        workerGeometry: netRenderer ? { ...renderList, nets: [] } : undefined,
        renderLegendOverlay,
        containerCssWidth: cssWidth,
        containerCssHeight: cssHeight,
        destroy() {
          layout.abort();
          resize?.disconnect();
          controls?.destroy();
          netRenderer?.destroy();
          renderer.destroy();
          interactions.destroy();
        }
      };

      if (!isBuildCurrent(token, graphKey)) {
        graphHandle.destroy();
        return;
      }

      state.components.graph = graphHandle;
      state.components.graphKey = graphKey;
      state.components.graphSelectedId = null;
      renderGraphWithViewport(graphHandle);

      if (isBuildCurrent(token, graphKey)) {
        graphBuildInFlight = null;
      }

      if (schematicVisible(state, dom)) {
        rerender();
      }

      await yieldToBrowser();
      if (state.components.graph !== graphHandle || state.components.graphKey !== graphKey) {
        return;
      }

      if (!schematicVisible(state, dom)) {
        // The provisional graph has no layout yet. Restart it on next entry.
        destroyComponentGraph();
        return;
      }
      try {
        const before = { ...viewport };
        const structural = layoutStructuralBoard(board);
        if (!structural) await runElkLayout(renderList, layout.signal, board);
        if (layout.signal.aborted || state.components.graph !== graphHandle) return;
        controls?.layoutReady();
        graphHandle.home = controls?.homeView(graphHandle.containerCssWidth, graphHandle.containerCssHeight)
          ?? initialViewport(renderList, graphHandle.containerCssWidth, graphHandle.containerCssHeight);
        if (before.x === viewport.x && before.y === viewport.y && before.scale === viewport.scale) {
          Object.assign(viewport, graphHandle.home);
        }
        workerRenderer?.invalidateLayout();
        // Samples taken while the loading overlay was visible do not count
        // as visible transitions on the first routed frame.
        state.components.graphLiveValues.clear();
        state.components.graphLayoutEngine = structural ? 'structural' : 'elk';
        if (!structural) state.components.graphElkAvailable = true;
      } catch {
        if (layout.signal.aborted || state.components.graph !== graphHandle) return;
        controls?.layoutError();
        state.components.graphLayoutEngine = 'error';
      }
      if (schematicVisible(state, dom)) rerender();
    } catch {
      if (isBuildCurrent(token, graphKey)) {
        graphBuildInFlight = null;
        state.components.graphLayoutEngine = 'error';
        if (dom.componentVisual) {
          dom.componentVisual.textContent = 'Unable to render component schematic.';
        }
      }
    }
  }

  function ensureComponentGraph(model: ComponentModel, rerender: () => void): LocalGraphHandle | null {
    if (!dom.componentVisual) {
      return null;
    }

    const requested = currentComponentGraphFocusNode();
    // Reframe a module inside the existing routed board. Navigating into
    // a component must not replace the canvas or recompute its geometry.
    const root = model.rootId ? model.nodes?.get(model.rootId) : null;
    const focusNode = state.components.graphShowChildren && requested?.kind !== 'signal-group'
      ? root || requested : requested;
    if (!focusNode) {
      return null;
    }

    const showChildren = !!state.components.graphShowChildren;
    const schematicKey = state.components.schematicBundle
      ? String(state.components.schematicBundle.generated_at || state.components.schematicBundle.runner || 'schem')
      : 'none';

    const graphKey =
      `${state.components.sourceKey}:d3:`
      + `${schematicKey}:${focusNode.id}:${showChildren ? 1 : 0}:`
      + `${focusNode.children.length}:${focusNode.signals.length}`;

    if (hasRenderableGraph(state.components.graph) && state.components.graphKey === graphKey) {
      return state.components.graph;
    }

    if (graphBuildInFlight && graphBuildInFlight.key === graphKey) {
      return null;
    }

    destroyComponentGraph();
    dom.componentVisual.innerHTML = '';
    dom.componentVisual.textContent = SCHEMATIC_LOADING_TEXT;
    state.components.graphLayoutEngine = 'loading';

    const token = graphBuildVersion + 1;
    graphBuildVersion = token;
    graphBuildInFlight = { token, key: graphKey };
    void buildComponentGraphAsync({
      model,
      focusNode,
      showChildren,
      graphKey,
      rerender,
      token
    });

    return null;
  }

  function renderComponentVisual({ node, model, rerender, signalsOnly }: RenderPanelOptions): {
    ok: boolean; reason?: string; snapshot?: ReadonlyMap<string, unknown>;
  } {
    if (!dom.componentVisual) {
      return { ok: false, reason: 'missing-container' };
    }

    if (!node || !model) {
      destroyComponentGraph();
      dom.componentVisual.textContent = 'Select a component to visualize.';
      return { ok: false, reason: 'missing-node' };
    }

    const graph = ensureComponentGraph(model, rerender);
    if (!graph) {
      if (state.components.graphLayoutEngine === 'loading') {
        // The builder owns the loading message. It can yield with canvases
        // mounted but no graph handle yet. Writing text here removes them.
        return { ok: false, reason: 'graph-loading' };
      }
      dom.componentVisual.textContent = 'Unable to render component schematic.';
      return { ok: false, reason: 'graph-unavailable' };
    }

    if (dom.componentVisual.clientWidth < 20 || dom.componentVisual.clientHeight < 20) {
      if (!signalsOnly && typeof globalThis.requestAnimationFrame === 'function') {
        globalThis.requestAnimationFrame(() => {
          if (schematicVisible(state, dom)) {
            rerender();
          }
        });
      }
      return { ok: false, reason: 'small-container' };
    }

    const renderList = graph.renderList;

    const cycle = Number(state.cycle) || 0;
    const previous = state.components.graphLiveValues;
    if (cycle < lastCycle) previous.clear();
    lastCycle = cycle;
    // Multiple pins and wires may share one exported signal. Read each
    // value once per visual sample, including unavailable signals.
    const snapshot = new Map<string, unknown>();
    const clearTransition = signalsOnly &&
      (renderList.nets.some(n => n.toggled) || renderList.pins.some(p => p.toggled));
    const sample = {
      renderList,
      signalLiveValueByName(name: string) {
        if (!snapshot.has(name)) snapshot.set(name, signalLiveValueByName(name));
        return snapshot.get(name);
      },
      toBigInt,
      highlightedSignal: state.components.graphHighlightedSignal,
      previousValues: previous
    };
    const owner = sample.highlightedSignal?.ownerId || state.components.graphFocusId;
    const nextValues = graph.board
      ? updateBoardActivity(graph.board, owner || graph.board.root.id, sample)
      : updateRenderActivity(sample);
    state.components.graphLiveValues = nextValues;
    // A second identical sample clears the last change highlight. Further
    // identical polls can skip both the drawing worker and label canvas.
    let redraw = !signalsOnly || clearTransition || previous.size !== nextValues.size;
    if (!redraw) {
      for (const [key, value] of nextValues) {
        if (previous.get(key) !== value) { redraw = true; break; }
      }
    }
    if (redraw) renderGraphWithViewport(graph);
    else graph.controls?.refreshValue();

    return { ok: true, snapshot };
  }

  function describeComponentGraphPanel({ selectedNode, focusNode }: DescribePanelOptions): PanelDescription {
    if (!selectedNode || !focusNode) {
      return {
        title: 'Component Schematic',
        meta: state.components.parseError || 'Load IR to inspect component connectivity.',
        focusPath: 'Focus: top',
        topDisabled: true,
        upDisabled: true
      };
    }

    const mode = state.components.graphShowChildren ? 'Schematic' : 'Symbol';
    const layout = state.components.graphLayoutEngine || 'none';
    const model = state.components.model;
    return {
      title: `${mode} · ${nodeDisplayPath(focusNode)}`,
      meta: `layout=${layout}`,
      focusPath: `Focus: ${nodeDisplayPath(focusNode)}`,
      topDisabled: !model || focusNode.id === model.rootId,
      upDisabled: !focusNode.parentId
    };
  }

  return {
    destroyComponentGraph,
    zoomInComponentGraph,
    zoomOutComponentGraph,
    resetComponentGraphViewport,
    renderComponentVisual,
    describeComponentGraphPanel
  };
}
