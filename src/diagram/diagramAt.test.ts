import { describe, expect, it } from 'vitest'
import type { DiagramNode, Problem } from '../content/types'
import { applyChange, diagramAt, type DiagramState } from './diagramAt'

const n = (id: string, x = 0, y = 0): DiagramNode => ({ id, label: id.toUpperCase(), kind: 'service', x, y })

const base: DiagramState = {
  nodes: [n('lb', 0, 0), n('app', 1, 0), n('db', 2, 0)],
  edges: [
    { from: 'lb', to: 'app' },
    { from: 'app', to: 'db' },
  ],
}

const edgeIds = (s: DiagramState) => s.edges.map((e) => `${e.from}->${e.to}`)
const nodeIds = (s: DiagramState) => s.nodes.map((x) => x.id)

describe('applyChange', () => {
  it('adds nodes and edges', () => {
    const s = applyChange({ nodes: [], edges: [] }, { addNodes: [n('a'), n('b', 1)], addEdges: [{ from: 'a', to: 'b' }] })
    expect(nodeIds(s)).toEqual(['a', 'b'])
    expect(edgeIds(s)).toEqual(['a->b'])
  })

  it('removeNodes also removes edges touching the node', () => {
    const s = applyChange(base, { removeNodes: ['db'] })
    expect(nodeIds(s)).toEqual(['lb', 'app'])
    expect(edgeIds(s)).toEqual(['lb->app'])
  })

  it('removeEdges then addEdges reroutes a path', () => {
    const s = applyChange(base, {
      removeEdges: ['app->db'],
      addNodes: [n('cache', 2, 1)],
      addEdges: [
        { from: 'app', to: 'cache' },
        { from: 'cache', to: 'db' },
      ],
    })
    expect(edgeIds(s)).toEqual(['lb->app', 'app->cache', 'cache->db'])
  })

  it('updateNodes changes label and position, keeps the rest', () => {
    const s = applyChange(base, { updateNodes: [{ id: 'db', label: 'Primary DB', y: 2 }] })
    const db = s.nodes.find((x) => x.id === 'db')!
    expect(db).toEqual({ id: 'db', label: 'Primary DB', kind: 'service', x: 2, y: 2 })
  })

  it('does not mutate its input', () => {
    const snapshot = structuredClone(base)
    applyChange(base, { removeNodes: ['db'], updateNodes: [{ id: 'app', label: 'X' }], addNodes: [n('z', 5)] })
    expect(base).toEqual(snapshot)
  })
})

const problem: Problem = {
  id: 'fixture',
  title: 'Fixture',
  summary: '',
  difficulty: 'beginner',
  tags: ['caching'],
  steps: [
    { phase: 'architecture', title: 's1', prompt: 'p', answer: 'a', diagram: { addNodes: [n('client'), n('app', 1)], addEdges: [{ from: 'client', to: 'app' }] } },
    { phase: 'architecture', title: 's2', prompt: 'p', answer: 'a', diagram: { addNodes: [n('db', 2)], addEdges: [{ from: 'app', to: 'db' }], updateNodes: [{ id: 'app', label: 'App Servers' }] } },
    { phase: 'tradeoffs', title: 's3', prompt: 'p', answer: 'a' },
  ],
}

describe('diagramAt', () => {
  it('unrevealed applies steps 0..step-1 only', () => {
    const v = diagramAt(problem, 1, false)
    expect(nodeIds(v)).toEqual(['client', 'app'])
    expect(v.nodes[1].label).toBe('APP')
    expect(v.highlighted.size).toBe(0)
  })

  it("revealed applies steps 0..step and highlights that step's added/updated ids", () => {
    const v = diagramAt(problem, 1, true)
    expect(nodeIds(v)).toEqual(['client', 'app', 'db'])
    expect(v.nodes[1].label).toBe('App Servers')
    expect([...v.highlighted].sort()).toEqual(['app', 'app->db', 'db'])
  })

  it('on a step with no diagram returns previous state, empty highlight', () => {
    const v = diagramAt(problem, 2, true)
    expect(nodeIds(v)).toEqual(['client', 'app', 'db'])
    expect(v.highlighted.size).toBe(0)
  })

  it('step 0 unrevealed is empty', () => {
    const v = diagramAt(problem, 0, false)
    expect(v.nodes).toEqual([])
    expect(v.edges).toEqual([])
  })
})
