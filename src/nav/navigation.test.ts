import { describe, expect, it } from 'vitest'
import type { Problem } from '../content/types'
import { canNext, canPrev, formatHash, next, parseHash, prev } from './navigation'

const step = { phase: 'requirements' as const, title: 't', prompt: 'p', answer: 'a' }
const problems: Problem[] = [{ id: 'url-shortener', title: 'U', summary: '', difficulty: 'beginner', tags: ['x'], steps: [step, step, step, step] }]

describe('next', () => {
  it('reveals an unrevealed step', () => {
    expect(next({ step: 0, revealed: false }, 4)).toEqual({ step: 0, revealed: true })
  })
  it('advances a revealed step to the next, unrevealed', () => {
    expect(next({ step: 0, revealed: true }, 4)).toEqual({ step: 1, revealed: false })
  })
  it('stays put on the last step when revealed', () => {
    expect(next({ step: 3, revealed: true }, 4)).toEqual({ step: 3, revealed: true })
  })
})

describe('prev', () => {
  it('hides a revealed step', () => {
    expect(prev({ step: 2, revealed: true })).toEqual({ step: 2, revealed: false })
  })
  it('goes back to the previous step, revealed', () => {
    expect(prev({ step: 2, revealed: false })).toEqual({ step: 1, revealed: true })
  })
  it('stays put on the first step when unrevealed', () => {
    expect(prev({ step: 0, revealed: false })).toEqual({ step: 0, revealed: false })
  })
})

describe('canNext / canPrev', () => {
  it('match the edges', () => {
    expect(canNext({ step: 3, revealed: true }, 4)).toBe(false)
    expect(canNext({ step: 3, revealed: false }, 4)).toBe(true)
    expect(canPrev({ step: 0, revealed: false })).toBe(false)
    expect(canPrev({ step: 0, revealed: true })).toBe(true)
  })
})

describe('parseHash', () => {
  it.each(['', '#', '#/', '#/nonsense', '#/p'])('%j is home', (h) => {
    expect(parseHash(h, problems)).toEqual({ name: 'home' })
  })
  it('parses an unrevealed step (1-based in URL)', () => {
    expect(parseHash('#/p/url-shortener/3', problems)).toEqual({ name: 'problem', id: 'url-shortener', nav: { step: 2, revealed: false } })
  })
  it('parses a revealed step', () => {
    expect(parseHash('#/p/url-shortener/3/r', problems)).toEqual({ name: 'problem', id: 'url-shortener', nav: { step: 2, revealed: true } })
  })
  it('unknown problem id is home', () => {
    expect(parseHash('#/p/nope/1', problems)).toEqual({ name: 'home' })
  })
  it('clamps step 0 and too-large steps', () => {
    expect(parseHash('#/p/url-shortener/0', problems)).toMatchObject({ nav: { step: 0 } })
    expect(parseHash('#/p/url-shortener/999', problems)).toMatchObject({ nav: { step: 3 } })
  })
  it('non-numeric or missing step is step 0', () => {
    expect(parseHash('#/p/url-shortener/abc', problems)).toMatchObject({ nav: { step: 0, revealed: false } })
    expect(parseHash('#/p/url-shortener', problems)).toMatchObject({ nav: { step: 0, revealed: false } })
  })
})

describe('formatHash', () => {
  it('formats home', () => {
    expect(formatHash({ name: 'home' })).toBe('#/')
  })
  it.each(['#/p/url-shortener/1', '#/p/url-shortener/3/r', '#/p/url-shortener/4'])('round-trips %s', (h) => {
    expect(formatHash(parseHash(h, problems))).toBe(h)
  })
})
