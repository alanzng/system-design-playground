import { edgeId, type DiagramChange, type DiagramEdge, type DiagramNode, type Problem } from '../content/types'

export interface DiagramState {
  nodes: DiagramNode[]
  edges: DiagramEdge[]
}

export interface DiagramView extends DiagramState {
  /** node ids and edge ids added or updated by the current step (only when revealed) */
  highlighted: Set<string>
}

/** Pure: returns a new state; order is removeEdges, removeNodes, updateNodes, addNodes, addEdges. */
export function applyChange(state: DiagramState, change: DiagramChange): DiagramState {
  const removedEdges = new Set(change.removeEdges ?? [])
  const removedNodes = new Set(change.removeNodes ?? [])
  const updates = new Map((change.updateNodes ?? []).map((u) => [u.id, u]))

  const nodes = state.nodes
    .filter((n) => !removedNodes.has(n.id))
    .map((n) => (updates.has(n.id) ? { ...n, ...updates.get(n.id) } : n))
    .concat(change.addNodes ?? [])

  const edges = state.edges
    .filter((e) => !removedEdges.has(edgeId(e)) && !removedNodes.has(e.from) && !removedNodes.has(e.to))
    .concat(change.addEdges ?? [])

  return { nodes, edges }
}

export function diagramAt(problem: Problem, step: number, revealed: boolean): DiagramView {
  const last = revealed ? step : step - 1
  let state: DiagramState = { nodes: [], edges: [] }
  for (let i = 0; i <= last && i < problem.steps.length; i++) {
    const change = problem.steps[i].diagram
    if (change) state = applyChange(state, change)
  }

  const highlighted = new Set<string>()
  const current = revealed ? problem.steps[step]?.diagram : undefined
  if (current) {
    current.addNodes?.forEach((n) => highlighted.add(n.id))
    current.updateNodes?.forEach((n) => highlighted.add(n.id))
    current.addEdges?.forEach((e) => highlighted.add(edgeId(e)))
  }
  return { ...state, highlighted }
}
