import { applyChange, type DiagramState } from '../diagram/diagramAt'
import { DIFFICULTIES, edgeId, PHASES, type Problem } from './types'

/** Longer labels overflow the fixed-width node box. */
export const MAX_LABEL = 16

/** Returns human-readable errors ("<id> step <n>: ..."); empty means valid. */
export function validateProblem(p: Problem): string[] {
  const errors: string[] = []
  if (!/^[a-z0-9-]+$/.test(p.id)) errors.push(`${p.id}: id must match [a-z0-9-]+`)
  if (p.steps.length === 0) errors.push(`${p.id}: has no steps`)
  if (!DIFFICULTIES.includes(p.difficulty)) errors.push(`${p.id}: difficulty must be one of ${DIFFICULTIES.join(', ')}`)
  if (p.tags.length < 1 || p.tags.length > 4 || p.tags.some((t) => !t.trim())) errors.push(`${p.id}: needs 1-4 tags`)

  for (const phase of PHASES) {
    if (!p.steps.some((s) => s.phase === phase)) errors.push(`${p.id}: missing phase ${phase}`)
  }

  let state: DiagramState = { nodes: [], edges: [] }
  let lastPhase = 0

  p.steps.forEach((step, i) => {
    const err = (msg: string) => errors.push(`${p.id} step ${i + 1}: ${msg}`)

    for (const field of ['title', 'prompt', 'answer'] as const) {
      if (!step[field]?.trim()) err(`${field} is empty`)
    }

    const phaseIndex = PHASES.indexOf(step.phase)
    if (phaseIndex < lastPhase) err(`phase ${step.phase} comes after ${PHASES[lastPhase]}`)
    lastPhase = Math.max(lastPhase, phaseIndex)

    const change = step.diagram
    if (!change) return

    const nodeIds = new Set(state.nodes.map((n) => n.id))
    const edgeIds = new Set(state.edges.map(edgeId))

    change.removeEdges?.forEach((id) => {
      if (!edgeIds.has(id)) err(`cannot remove edge ${id}: it does not exist`)
    })
    change.removeNodes?.forEach((id) => {
      if (!nodeIds.has(id)) err(`cannot remove node ${id}: it does not exist`)
    })
    const remaining = new Set([...nodeIds].filter((id) => !change.removeNodes?.includes(id)))
    change.updateNodes?.forEach((u) => {
      if (!remaining.has(u.id)) err(`cannot update node ${u.id}: it does not exist`)
    })
    change.addNodes?.forEach((n) => {
      if (remaining.has(n.id)) err(`node ${n.id} already exists`)
      remaining.add(n.id)
    })

    for (const n of [...(change.addNodes ?? []), ...(change.updateNodes ?? [])]) {
      if (n.label !== undefined && n.label.length > MAX_LABEL) err(`node ${n.id} label "${n.label}" is longer than ${MAX_LABEL} characters`)
    }

    const next = applyChange(state, change)
    const liveEdges = new Set(next.edges.slice(0, next.edges.length - (change.addEdges?.length ?? 0)).map(edgeId))
    change.addEdges?.forEach((e) => {
      const id = edgeId(e)
      for (const end of [e.from, e.to]) {
        if (!remaining.has(end)) err(`edge ${id} points at missing node ${end}`)
      }
      if (liveEdges.has(id)) err(`edge ${id} already exists`)
      liveEdges.add(id)
    })

    const seen = new Map<string, string>()
    for (const n of next.nodes) {
      const key = `${n.x},${n.y}`
      const other = seen.get(key)
      if (other) err(`nodes ${other} and ${n.id} are at the same position (${key})`)
      else seen.set(key, n.id)
    }

    state = next
  })

  return errors
}
