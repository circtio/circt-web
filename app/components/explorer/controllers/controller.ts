import { createExplorerModelController } from './model_controller';
import { createExplorerInspectorController } from './inspector_controller';
import { createExplorerGraphController } from './graph/controller';
import { schematicVisible } from '../lib/schematic_focus';
import { loadHierarchySources } from '../services/hierarchy_sources';
import '../ui/outline_panel';
import {
  renderComponentLiveSignalsView,
  renderComponentConnectionsView,
  clearComponentConnectionsView
} from '../ui/schematic_panel';
import type {
  ComponentModel,
  ExplorerDomRefs,
  ExplorerRuntimeLike,
  ExplorerStateLike
} from '../lib/types';

interface ComponentExplorerControllerOptions {
  dom: ExplorerDomRefs;
  state: ExplorerStateLike;
  runtime: ExplorerRuntimeLike;
  scheduleReduxUxSync: (reason: string) => void;
  currentComponentSourceText: () => string;
  componentSignalPreviewLimit?: number;
}

function requireFn(name: string, fn: unknown): void {
  if (typeof fn !== 'function') {
    throw new Error(`createComponentExplorerController requires function: ${name}`);
  }
}

export function createComponentExplorerController({
  dom,
  state,
  runtime,
  scheduleReduxUxSync,
  currentComponentSourceText,
  componentSignalPreviewLimit = 180
}: ComponentExplorerControllerOptions) {
  if (!dom || !state || !runtime) {
    throw new Error('createComponentExplorerController requires dom/state/runtime');
  }
  requireFn('scheduleReduxUxSync', scheduleReduxUxSync);
  requireFn('currentComponentSourceText', currentComponentSourceText);

  const modelController = createExplorerModelController({
    dom,
    state,
    runtime,
    currentComponentSourceText
  });

  const inspectorController = createExplorerInspectorController({
    dom,
    state,
    runtime,
    componentSignalPreviewLimit,
    renderComponentLiveSignalsView,
    renderComponentConnectionsView,
    clearComponentConnectionsView
  });

  function selectComponent(id: string) {
    if (!state.components.model?.nodes.has(id) || id === state.components.selectedNodeId) return;
    state.components.selectedNodeId = id;
    scheduleReduxUxSync('componentSelect');
  }

  for (const diagram of [dom.componentTree, dom.systemDiagram]) {
    diagram?.setSession?.(state, inspectorController.signalLiveValue, selectComponent);
  }

  function activeHierarchy() {
    if (state.activeTab === 'componentTab') return dom.componentTree;
    const embed = dom.systemDiagram;
    return state.activeTab === 'ioTab' && embed && !embed.hidden && embed.clientWidth && embed.clientHeight
      ? embed : null;
  }

  function renderComponentTree() {
    activeHierarchy()?.refreshHierarchy?.();
  }

  let sourceModel: ComponentModel | null = null;
  function renderComponentViews(): void {
    const model = state.components.model;
    if (model && sourceModel !== model && isComponentTabActive()) {
      sourceModel = model;
      if (!state.components.sourceBundle) {
        void loadHierarchySources(state).then(() => {
          if (state.components.model !== model) return;
          renderComponentTree();
          if (schematicVisible(state, dom)) graphController.renderComponentGraphPanel();
        });
      }
    }
    renderComponentTree();
    if (schematicVisible(state, dom)) graphController.renderComponentGraphPanel();
  }

  const graphController = createExplorerGraphController({
    dom,
    state,
    runtime,
    currentComponentGraphFocusNode: modelController.currentComponentGraphFocusNode,
    currentSelectedComponentNode: modelController.currentSelectedComponentNode,
    renderComponentTree,
    renderComponentViews,
    createSchematicElements: inspectorController.createSchematicElements,
    signalLiveValueByName: inspectorController.signalLiveValueByName,
    renderComponentLiveSignals: inspectorController.renderComponentLiveSignals,
    renderComponentConnections: inspectorController.renderComponentConnections
  });

  function setComponentGraphFocus(nodeId: unknown, showChildren = true): void {
    const changed = modelController.setComponentGraphFocus(nodeId, showChildren);
    if (!changed) {
      return;
    }

    renderComponentViews();
    scheduleReduxUxSync('setComponentGraphFocus');
  }

  function isComponentTabActive(): boolean {
    return !!activeHierarchy() || schematicVisible(state, dom);
  }

  function refreshComponentSignals(): void {
    activeHierarchy()?.refreshActivity?.();
    if (schematicVisible(state, dom)) graphController.refreshGraphSignals();
  }

  function rebuildComponentExplorer(
    meta = runtime.irMeta,
    source = currentComponentSourceText()
  ): void {
    modelController.rebuildComponentExplorer(meta, source);
    renderComponentViews();
  }

  function refreshComponentExplorer(): void {
    modelController.refreshComponentExplorer();
    // On reentry there is no previous visible sample to compare against.
    if (schematicVisible(state, dom)) state.components.graphLiveValues.clear();
    renderComponentViews();
  }

  function zoomComponentGraphIn(): boolean {
    return graphController.zoomInComponentGraph();
  }

  function zoomComponentGraphOut(): boolean {
    return graphController.zoomOutComponentGraph();
  }

  function resetComponentGraphViewport(): boolean {
    return graphController.resetComponentGraphViewport();
  }

  return {
    ensureComponentSelection: modelController.ensureComponentSelection,
    ensureComponentGraphFocus: modelController.ensureComponentGraphFocus,
    currentComponentGraphFocusNode: modelController.currentComponentGraphFocusNode,
    setComponentGraphFocus,
    renderComponentTree,
    currentSelectedComponentNode: modelController.currentSelectedComponentNode,
    isComponentTabActive,
    renderComponentViews,
    refreshActiveComponentTab: renderComponentViews,
    refreshComponentSignals,
    zoomComponentGraphIn,
    zoomComponentGraphOut,
    resetComponentGraphViewport,
    destroyComponentGraph: graphController.destroyComponentGraph,
    signalLiveValue: inspectorController.signalLiveValue,
    rebuildComponentExplorer,
    refreshComponentExplorer
  };
}
