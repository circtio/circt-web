import type { ExplorerDomRefs, ExplorerStateLike } from './types';

/** The same panel may be mounted in System or open in its own tab. */
export function schematicVisible(state: ExplorerStateLike, dom: ExplorerDomRefs): boolean {
  if (state.activeTab === 'componentGraphTab') return true;
  const embed = dom.componentVisual?.closest?.('[data-embedded-schematic]');
  return !!embed && embed.clientWidth > 0 && embed.clientHeight > 0;
}

export function focusSchematic(
  state: ExplorerStateLike, nodeId: string, signalName?: string | null, liveName?: string | null
): void {
  const c = state.components;
  if (!c.model?.nodes.has(nodeId)) return;
  c.selectedNodeId = c.graphFocusId = c.graphCenterId = nodeId;
  c.graphShowChildren = true;
  c.graphLastTap = null;
  c.graphSelectedId = null;
  c.graphHighlightedSignal = signalName || liveName
    ? { signalName: signalName || null, liveName: liveName || null, centerOnOpen: true } : null;
}
