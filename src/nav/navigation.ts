import type { Problem } from '../content/types'

/** step is 0-based; every step before `step` counts as revealed. */
export interface NavState {
  step: number
  revealed: boolean
}

export type Route = { name: 'home' } | { name: 'problem'; id: string; nav: NavState }

export const canNext = (s: NavState, total: number): boolean => !s.revealed || s.step < total - 1

export const canPrev = (s: NavState): boolean => s.revealed || s.step > 0

export function next(s: NavState, total: number): NavState {
  if (!s.revealed) return { step: s.step, revealed: true }
  if (s.step < total - 1) return { step: s.step + 1, revealed: false }
  return s
}

export function prev(s: NavState): NavState {
  if (s.revealed) return { step: s.step, revealed: false }
  if (s.step > 0) return { step: s.step - 1, revealed: true }
  return s
}

export function parseHash(hash: string, problems: Problem[]): Route {
  const parts = hash.replace(/^#?\/?/, '').split('/')
  if (parts[0] !== 'p' || !parts[1]) return { name: 'home' }
  const problem = problems.find((p) => p.id === parts[1])
  if (!problem) return { name: 'home' }

  const n = Number.parseInt(parts[2] ?? '', 10)
  const step = Number.isNaN(n) ? 0 : Math.min(Math.max(n - 1, 0), problem.steps.length - 1)
  return { name: 'problem', id: problem.id, nav: { step, revealed: parts[3] === 'r' } }
}

export function formatHash(r: Route): string {
  if (r.name === 'home') return '#/'
  return `#/p/${r.id}/${r.nav.step + 1}${r.nav.revealed ? '/r' : ''}`
}
