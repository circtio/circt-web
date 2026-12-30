import { formatSignalValue } from '@circt/visualizer';
import { canSamplePin } from '../../sim/runtime/backend_defs';
import { toBigInt, formatValue } from '../../../core/lib/numeric_utils';
import { moduleAssignments } from '../lib/schematic_assignments';
import { createSchematicElementBuilder } from '../lib/schematic_element_builder';
import { directPinAliases, nodeDisplayPath, ellipsizeText } from '../lib/model_utils';
import {
  formatSourceBackedComponentCode,
  formatComponentCode,
  componentSignalLookup as buildComponentSignalLookup,
  resolveNodeSignalRef as resolveNodeSignalRefModel,
  collectExprSignalNames as collectExprSignalNamesModel,
  findComponentSchematicEntry as findComponentSchematicEntryModel,
  summarizeExpr as summarizeExprModel,
  collectConnectionRows as collectConnectionRowsModel
} from '../lib/inspector_model';
import type {
  ComponentModel,
  ComponentNode,
  ComponentSignal,
  ExplorerDomRefs,
  ExplorerRuntimeLike,
  ExplorerStateLike,
  SchematicBundleEntry,
  UnknownRecord
} from '../lib/types';

interface SignalRef {
  name: string;
  liveName: string | null;
  width: number;
  valueKey: string;
}

interface InspectorControllerOptions {
  dom: ExplorerDomRefs;
  state: ExplorerStateLike;
  runtime: ExplorerRuntimeLike;
  componentSignalPreviewLimit?: number;
  renderComponentInspectorView?: (options: {
    dom: ExplorerDomRefs;
    node: ComponentNode | null;
    parseError: string;
    signalRows: Array<ComponentSignal & { value: unknown }>;
    hiddenSignalCount: number;
    codeTextRhdl: string;
    codeTextVerilog: string;
    title: string;
    metaText: string;
    signalMetaText: string;
    formatValue: typeof formatValue;
  }) => void;
  renderComponentLiveSignalsView: (
    dom: ExplorerDomRefs,
    data: UnknownRecord,
    formatter: typeof formatValue
  ) => void;
  renderComponentConnectionsView: (
    dom: ExplorerDomRefs,
    metaText: string,
    rows: Array<{ type: string; source: string; target: string; details: string }>,
    hiddenCount: number
  ) => void;
  clearComponentConnectionsView: (dom: ExplorerDomRefs, metaText: string) => void;
}

function requireFn(name: string, fn: unknown): void {
  if (typeof fn !== 'function') {
    throw new Error(`createExplorerInspectorController requires function: ${name}`);
  }
}

export function createExplorerInspectorController({
  dom,
  state,
  runtime,
  componentSignalPreviewLimit = 180,
  renderComponentInspectorView,
  renderComponentLiveSignalsView,
  renderComponentConnectionsView,
  clearComponentConnectionsView
}: InspectorControllerOptions) {
  if (!dom || !state || !runtime) {
    throw new Error('createExplorerInspectorController requires dom/state/runtime');
  }
  requireFn('renderComponentLiveSignalsView', renderComponentLiveSignalsView);
  requireFn('renderComponentConnectionsView', renderComponentConnectionsView);
  requireFn('clearComponentConnectionsView', clearComponentConnectionsView);

  function componentSignalLookup(node: ComponentNode | null): Map<string, ComponentSignal> {
    return buildComponentSignalLookup(node);
  }

  function resolveNodeSignalRef(
    node: ComponentNode | null,
    lookup: Map<string, ComponentSignal>,
    signalName: unknown,
    width = 1,
    signalSet: Set<string> | null = null
  ): SignalRef | null {
    return resolveNodeSignalRefModel({
      state,
      runtime,
      node,
      lookup,
      signalName,
      width,
      signalSet
    });
  }

  function collectExprSignalNames(
    expr: unknown,
    out = new Set<string>(),
    maxSignals = 20
  ): Set<string> {
    return collectExprSignalNamesModel(expr, out, maxSignals);
  }

  function findComponentSchematicEntry(node: ComponentNode | null): SchematicBundleEntry | null {
    return findComponentSchematicEntryModel(state, node);
  }

  function summarizeExpr(expr: unknown): string {
    return summarizeExprModel(expr);
  }

  const schematicElementBuilder = createSchematicElementBuilder({
    state,
    runtime,
    componentSignalLookup,
    resolveNodeSignalRef,
    collectExprSignalNames,
    findComponentSchematicEntry,
    summarizeExpr,
    ellipsizeText
  });

  function signalLiveValue(signal: ComponentSignal): unknown {
    return signal?.liveName ? signalLiveValueByName(signal.liveName) : null;
  }

  const pinAliases = new WeakMap<ComponentModel, Map<string, string>>();
  function signalLiveValueByName(liveName: string): unknown {
    const sim = runtime.sim;
    if (!sim || !liveName) return null;
    try {
      // The worker exposes the backend's sampled slots. The source IR can
      // contain many more signals, and peek on an absent slot returns zero.
      if (sim.has_signal && !sim.has_signal(liveName)) {
        const model = state.components.model;
        if (!sim.features?.sampledPins || !model) return null;
        let aliases = pinAliases.get(model);
        if (!aliases) {
          aliases = directPinAliases(model);
          pinAliases.set(model, aliases);
        }
        const pin = aliases.get(liveName);
        return pin && sim.has_signal(pin) && canSamplePin(sim, pin) ? sim.peek(pin) : null;
      }
      if (!sim.has_signal && runtime.irMeta?.widths && !runtime.irMeta.widths.has(liveName)) return null;
      return canSamplePin(sim, liveName) ? sim.peek(liveName) : null;
    } catch {
      return null;
    }
  }

  // Layout completion updates the graph without changing its connections.
  // Either a new model or a late schematic bundle can replace the rows.
  let connections: {
    node: ComponentNode;
    entry: SchematicBundleEntry | null;
    hdl: ReturnType<typeof moduleAssignments> | null;
  } | undefined;

  function renderComponentConnections(node: ComponentNode | null): void {
    if (!node) {
      connections = undefined;
      clearComponentConnectionsView(dom, state.components.parseError || 'Select a component to inspect connections.');
      return;
    }

    const entry = findComponentSchematicEntry(node);
    const hdl = entry ? null : moduleAssignments(state, node);
    if (connections?.node === node && connections.entry === entry && connections.hdl === hdl) return;
    const rows = collectConnectionRowsModel(state, node);
    for (const { target, inputs, mux } of hdl?.assignments || []) {
      rows.push({
        type: 'wire', source: inputs.join(', ') || 'HDL expression', target,
        details: mux ? 'conditional assignment' : 'continuous assignment'
      });
    }
    const maxRows = 420;
    renderComponentConnectionsView(
      dom,
      `${rows.length} connections in ${nodeDisplayPath(node)}`,
      rows.slice(0, maxRows),
      Math.max(0, rows.length - maxRows)
    );
    connections = { node, entry, hdl };
  }

  function sampleInspectorSignals(node: ComponentNode | null) {
    const signalRows: Array<ComponentSignal & { value: unknown }> = node
      ? node.signals.slice(0, componentSignalPreviewLimit).map((signal) => ({
        ...signal,
        value: signalLiveValue(signal)
      }))
      : [];
    const hiddenSignalCount = node ? Math.max(0, node.signals.length - signalRows.length) : 0;

    return { signalRows, hiddenSignalCount, formatValue };
  }

  function renderComponentInspector(node: ComponentNode | null): void {
    if (!renderComponentInspectorView) return;
    const { signalRows, hiddenSignalCount } = sampleInspectorSignals(node);
    const codeTextRhdl = node
      ? (formatSourceBackedComponentCode(state, node, 'rhdl', state.components.model as ComponentModel | null)
        || formatComponentCode(node))
      : '';
    const codeTextVerilog = node
      ? (formatSourceBackedComponentCode(state, node, 'verilog', state.components.model as ComponentModel | null)
        || formatComponentCode(node))
      : '';

    renderComponentInspectorView({
      dom,
      node,
      parseError: state.components.parseError,
      signalRows,
      hiddenSignalCount,
      codeTextRhdl,
      codeTextVerilog,
      title: node ? nodeDisplayPath(node) : 'Component Details',
      metaText: node ? `kind=${node.kind} | children=${node.children.length} | signals=${node.signals.length}` : '',
      signalMetaText: node ? `showing ${signalRows.length}/${node.signals.length} signals` : '',
      formatValue
    });
  }

  function renderComponentLiveSignals(node: ComponentNode | null, snapshot?: ReadonlyMap<string, unknown>): void {
    const read = (name?: string | null) => {
      if (!name) return null;
      return snapshot?.has(name) ? snapshot.get(name) : signalLiveValueByName(name);
    };
    const highlight = state.components.graphHighlightedSignal;
    const signals = node?.signals || [];
    const graph = state.components.graph;
    const nets = graph?.board?.groups.get(node?.id || '')?.local.nets || graph?.renderList?.nets || [];
    const routes = new Map<string, string>();
    for (const net of nets) {
      if (net.liveName) routes.set(net.liveName, net.id);
      if (net.signalName) routes.set(net.signalName, net.id);
    }
    const rows = signals.slice(0, 120).map(signal => ({
      fullName: signal.fullName || signal.name,
      width: signal.width,
      netId: routes.get(signal.liveName || '') || routes.get(signal.fullName) || routes.get(signal.name),
      value: read(signal.liveName),
      matchesHighlight: !!highlight && (
        (!!highlight.liveName && (signal.liveName === highlight.liveName || signal.fullName === highlight.liveName))
        || (!!highlight.signalName && (signal.name === highlight.signalName || signal.fullName === highlight.signalName))
      )
    }));

    // A flattened IR can omit a child module's declarations while its
    // schematic still identifies sampled signals. Also retain a selected
    // wire when it falls outside the bounded table.
    if (!signals.length || (highlight && !rows.some(row => row.matchesHighlight))) {
      for (const net of nets) {
        const selected = !!net.selected;
        if (!selected && (signals.length || rows.length >= 120)) continue;
        rows.push({
          fullName: net.signalName || net.liveName || net.id,
          width: net.signalWidth || 1,
          netId: net.id,
          value: read(net.liveName),
          matchesHighlight: selected
        });
      }
    }
    renderComponentLiveSignalsView(dom, {
      signals: rows,
      highlight,
      highlightedRows: rows.filter(row => row.matchesHighlight).length,
      highlightLabel: node ? `Highlighted wire not in ${node.name}` : '',
      extraSignals: Math.max(0, (signals.length || nets.length) - rows.length)
    }, (v: unknown, width = 1) => formatSignalValue(toBigInt(v), Number(width) || 1));
  }

  function createSchematicElements(
    model: ComponentModel,
    focusNode: ComponentNode,
    showChildren: boolean
  ): unknown[] {
    return schematicElementBuilder.createComponentSchematicElements(model, focusNode, showChildren);
  }

  return {
    signalLiveValue,
    signalLiveValueByName,
    componentSignalLookup,
    resolveNodeSignalRef,
    collectExprSignalNames,
    findComponentSchematicEntry,
    summarizeExpr,
    renderComponentInspector,
    sampleInspectorSignals,
    renderComponentLiveSignals,
    renderComponentConnections,
    createSchematicElements
  };
}
