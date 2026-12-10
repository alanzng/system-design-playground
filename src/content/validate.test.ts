import { describe, expect, it } from 'vitest'
import { problems } from './problems'
import type { Phase, Problem, Step } from './types'
import { PHASES } from './types'
import { validateProblem } from './validate'

const step = (phase: Phase, extra: Partial<Step> = {}): Step => ({ phase, title: 't', prompt: 'p', answer: 'a', ...extra })

const valid = (): Problem => ({
  id: 'fixture',
  title: 'Fixture',
  summary: 's',
  difficulty: 'beginner',
  tags: ['caching'],
  steps: [
    step('requirements'),
    step('estimation'),
    step('api-data'),
    step('architecture', {
      diagram: {
        addNodes: [
          { id: 'app', label: 'App', kind: 'service', x: 0, y: 0 },
          { id: 'db', label: 'DB', kind: 'db', x: 1, y: 0 },
        ],
        addEdges: [{ from: 'app', to: 'db' }],
      },
    }),
    step('deep-dive'),
    step('tradeoffs'),
  ],
})

const withStep = (i: number, s: Partial<Step>): Problem => {
  const p = valid()
  p.steps[i] = { ...p.steps[i], ...s }
  return p
}

describe('validateProblem', () => {
  it('accepts a valid problem', () => {
    expect(validateProblem(valid())).toEqual([])
  })

  it('rejects a bad id', () => {
    expect(validateProblem({ ...valid(), id: 'Bad Id' })).toEqual([expect.stringMatching(/id/)])
  })

  it('rejects a problem with no steps', () => {
    expect(validateProblem({ ...valid(), steps: [] }).join()).toMatch(/no steps/)
  })

  it('rejects a missing phase', () => {
    const p = valid()
    p.steps = p.steps.filter((s) => s.phase !== 'deep-dive')
    expect(validateProblem(p).join()).toMatch(/missing phase deep-dive/)
  })

  it('rejects phases going backwards', () => {
    const p = valid()
    p.steps.push(step('requirements'))
    expect(validateProblem(p)).toEqual([expect.stringMatching(/^fixture step 7: phase requirements comes after tradeoffs/)])
  })

  it('rejects a duplicate node id', () => {
    const p = withStep(4, { diagram: { addNodes: [{ id: 'db', label: 'x', kind: 'db', x: 3, y: 3 }] } })
    expect(validateProblem(p)).toEqual([expect.stringMatching(/^fixture step 5: node db already exists/)])
  })

  it('rejects an edge to a missing node (removed earlier)', () => {
    const p = withStep(4, { diagram: { removeNodes: ['db'] } })
    p.steps[5] = { ...p.steps[5], diagram: { addEdges: [{ from: 'app', to: 'db' }] } }
    expect(validateProblem(p)).toEqual([expect.stringMatching(/^fixture step 6: edge app->db .*missing node db/)])
  })

  it('rejects a duplicate edge', () => {
    const p = withStep(4, { diagram: { addEdges: [{ from: 'app', to: 'db' }] } })
    expect(validateProblem(p)).toEqual([expect.stringMatching(/edge app->db already exists/)])
  })

  it('rejects update/remove of things that do not exist', () => {
    const p = withStep(4, { diagram: { updateNodes: [{ id: 'nope', label: 'x' }], removeNodes: ['gone'], removeEdges: ['a->b'] } })
    const errors = validateProblem(p).join('\n')
    expect(errors).toMatch(/update.*nope/)
    expect(errors).toMatch(/remove node gone/)
    expect(errors).toMatch(/remove edge a->b/)
  })

  it('rejects two nodes at the same position', () => {
    const p = withStep(4, { diagram: { addNodes: [{ id: 'cache', label: 'C', kind: 'cache', x: 1, y: 0 }] } })
    expect(validateProblem(p)).toEqual([expect.stringMatching(/nodes db and cache are at the same position/)])
  })

  it('rejects node labels longer than 16 characters (they overflow the box)', () => {
    const p = withStep(4, { diagram: { addNodes: [{ id: 'q', label: 'A Very Long Label Here', kind: 'queue', x: 5, y: 5 }], updateNodes: [{ id: 'db', label: 'Another Long Label!!' }] } })
    const errors = validateProblem(p).join('\n')
    expect(errors).toMatch(/node q label .*longer than 16/)
    expect(errors).toMatch(/node db label .*longer than 16/)
  })

  it('rejects a problem without tags or with more than 4', () => {
    expect(validateProblem({ ...valid(), tags: [] }).join()).toMatch(/1.4 tags/)
    expect(validateProblem({ ...valid(), tags: ['a', 'b', 'c', 'd', 'e'] }).join()).toMatch(/1.4 tags/)
  })

  it('rejects an unknown difficulty', () => {
    expect(validateProblem({ ...valid(), difficulty: 'easy' as never }).join()).toMatch(/difficulty/)
  })

  it('rejects empty title, prompt or answer', () => {
    const p = withStep(0, { title: ' ', prompt: '', answer: '' })
    const errors = validateProblem(p).join('\n')
    expect(errors).toMatch(/title/)
    expect(errors).toMatch(/prompt/)
    expect(errors).toMatch(/answer/)
  })
})

describe('real problems', () => {
  it('have unique ids', () => {
    const ids = problems.map((p) => p.id)
    expect(new Set(ids).size).toBe(ids.length)
  })

  it('PHASES has all six phases', () => {
    expect(PHASES).toHaveLength(6)
  })

  describe.each(problems.map((p) => [p.id, p] as const))('%s', (_id, p) => {
    it('is valid', () => {
      expect(validateProblem(p)).toEqual([])
    })

    it('grows the diagram over at least 3 architecture steps', () => {
      expect(p.steps.filter((s) => s.phase === 'architecture' && s.diagram).length).toBeGreaterThanOrEqual(3)
    })
  })
})
