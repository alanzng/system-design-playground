import { describe, expect, it } from 'vitest'
import type { Problem } from '../content/types'
import { searchProblems } from './searchProblems'

const problem = (id: string, title: string, summary: string, tags: string[], stepTitles: string[] = ['Intro']): Problem => ({
  id,
  title,
  summary,
  difficulty: id === 'cache' ? 'advanced' : 'beginner',
  tags,
  steps: stepTitles.map((t) => ({ phase: 'requirements', title: t, prompt: 'p', answer: 'a' })),
})

const problems = [
  problem('limiter', 'Design a Rate Limiter', 'Cap requests per client.', ['algorithms', 'Redis']),
  problem('chat', 'Design a Chat App', 'Messaging with a cache of recent messages.', ['WebSockets']),
  problem('cache', 'Design a Distributed Cache', 'Sub-millisecond reads.', ['replication'], ['Shard with consistent hashing']),
]

const ids = (q: string) => searchProblems(problems, q).map((r) => r.problem.id)

describe('searchProblems', () => {
  it('returns every problem, in order, for an empty query', () => {
    expect(ids('')).toEqual(['limiter', 'chat', 'cache'])
    expect(ids('   ')).toEqual(['limiter', 'chat', 'cache'])
  })

  it('matches titles regardless of case', () => {
    expect(ids('CHAT')).toEqual(['chat'])
  })

  it('matches tags', () => {
    expect(ids('redis')).toEqual(['limiter'])
  })

  it('requires every word to match', () => {
    expect(ids('cache advanced')).toEqual(['cache'])
  })

  it('ranks a title match above a summary match', () => {
    expect(ids('cache')).toEqual(['cache', 'chat'])
  })

  it('reports the step title when the match was inside a step', () => {
    const [r] = searchProblems(problems, 'consistent hashing')
    expect(r.problem.id).toBe('cache')
    expect(r.matchedStep).toBe('Shard with consistent hashing')
    expect(searchProblems(problems, 'chat')[0].matchedStep).toBeUndefined()
  })

  it('returns nothing when no problem matches', () => {
    expect(ids('blockchain')).toEqual([])
  })
})
