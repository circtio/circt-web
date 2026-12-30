import { schematicVisible } from '../../lib/schematic_focus';
import { createExplorerGraphRuntimeService } from '../../services/graph_runtime_service';
import type {
  ComponentModel,
  ComponentNode,
  ExplorerDomRefs,
  ExplorerRuntimeLike,
  ExplorerStateLike
} from '../../lib/types';

interface GraphControllerOptions {
  dom: ExplorerDomRefs;
  state: ExplorerStateLike;
  runtime: ExplorerRuntimeLike;
  currentComponentGraphFocusNode: () => ComponentNode | null;
  currentSelectedComponentNode: () => ComponentNode | null;
  renderComponentTree: () => void;
  renderComponentViews: () => void;
  createSchematicElements: (
    model: ComponentModel,
    focusNode: ComponentNode,
    showChildren: boolean
  ) => unknown[];
  signalLiveValueByName: (liveName: string) => unknown;
  renderComponentLiveSignals: (node: ComponentNode | null, snapshot?: ReadonlyMap<string, unknown>) => void;
  renderComponentConnections: (node: ComponentNode | null) => void;
}

function requireFn(name: string, fn: unknown): void {
  if (typeof fn !== 'function') {
    throw new Error(`createExplorerGraphController requires function: ${name}`);
  }
}

export function createExplorerGraphController({
  dom,
  state,
  runtime,
  currentComponentGraphFocusNode,
  currentSelectedComponentNode,
  renderComponentTree,
  renderComponentViews,
  createSchematicElements,
  signalLiveValueByName,
  renderComponentLiveSignals,
  renderComponentConnections
}: GraphControllerOptions) {
  if (!dom || !state || !runtime) {
    throw new Error('createExplorerGraphController requires dom/state/runtime');
  }
  requireFn('currentComponentGraphFocusNode', currentComponentGraphFocusNode);
  requireFn('currentSelectedComponentNode', currentSelectedComponentNode);
  requireFn('renderComponentTree', renderComponentTree);
  requireFn('renderComponentViews', renderComponentViews);
  requireFn('createSchematicElements', createSchematicElements);
  requireFn('signalLiveValueByName', signalLiveValueByName);
  requireFn('renderComponentLiveSignals', renderComponentLiveSignals);
  requireFn('renderComponentConnections', renderComponentConnections);

  const reducedMotion = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)');
  let lastPoll = -Infinity;

  const runtimeService = createExplorerGraphRuntimeService({
    dom,
    state,
    currentComponentGraphFocusNode,
    renderComponentTree,
    renderComponentViews,
    createSchematicElements,
    signalLiveValueByName,
    isTraceEnabled: () => runtime.sim?.trace_enabled?.() === true
  });

  function renderComponentGraphPanel(): void {
    const selectedNode = currentSelectedComponentNode();
    const focusNode = currentComponentGraphFocusNode();
    const panelState = runtimeService.describeComponentGraphPanel({ selectedNode, focusNode });

    if (dom.componentGraphTitle) {
      dom.componentGraphTitle.textContent = panelState.title;
    }
    if (dom.componentGraphMeta) {
      dom.componentGraphMeta.textContent = panelState.meta;
    }
    if (dom.componentGraphFocusPath) {
      dom.componentGraphFocusPath.textContent = panelState.focusPath;
    }
    if (dom.componentGraphTopBtn) {
      dom.componentGraphTopBtn.disabled = panelState.topDisabled;
    }
    if (dom.componentGraphUpBtn) {
      dom.componentGraphUpBtn.disabled = panelState.upDisabled;
    }

    if (!selectedNode || !focusNode) {
      runtimeService.renderComponentVisual({
        node: null,
        model: null,
        rerender: renderComponentGraphPanel
      });
      renderComponentLiveSignals(null);
      renderComponentConnections(null);
      return;
    }

    const { snapshot } = runtimeService.renderComponentVisual({
      node: selectedNode,
      model: state.components.model,
      rerender: renderComponentGraphPanel
    });
    renderComponentLiveSignals(focusNode, snapshot);
    renderComponentConnections(focusNode);
  }

  function refreshGraphSignals(): void {
    if (!schematicVisible(state, dom)) return;
    // Sample the latest machine snapshot at a readable rate. This is separate
    // from VCD recording, clocking, and direct interactions such as Step.
    const now = performance.now();
    if (state.running && now - lastPoll < (reducedMotion?.matches ? 350 : 50)) return;
    lastPoll = now;
    const { snapshot } = runtimeService.renderComponentVisual({
      node: currentSelectedComponentNode(),
      model: state.components.model,
      rerender: renderComponentGraphPanel,
      signalsOnly: true
    });
    renderComponentLiveSignals(currentComponentGraphFocusNode(), snapshot);
  }

  return {
    refreshGraphSignals,
    destroyComponentGraph: runtimeService.destroyComponentGraph,
    zoomInComponentGraph: runtimeService.zoomInComponentGraph,
    zoomOutComponentGraph: runtimeService.zoomOutComponentGraph,
    resetComponentGraphViewport: runtimeService.resetComponentGraphViewport,
    renderComponentGraphPanel
  };
}
