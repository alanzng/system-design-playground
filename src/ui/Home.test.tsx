import { render, screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import type { Problem } from '../content/types'
import { Home } from './Home'

const p = (id: string, difficulty: Problem['difficulty'], tags: string[]): Problem => ({
  id,
  title: `Design ${id}`,
  summary: 'summary',
  difficulty,
  tags,
  steps: [{ phase: 'requirements', title: 't', prompt: 'p', answer: 'a' }],
})

describe('Home', () => {
  it('shows difficulty and topic tags on each card', () => {
    render(<Home problems={[p('a', 'beginner', ['caching', 'queues']), p('b', 'advanced', ['CAP'])]} />)
    const [first, second] = screen.getAllByRole('link')
    expect(within(first).getByText('Beginner')).toBeInTheDocument()
    expect(within(first).getByText('caching')).toBeInTheDocument()
    expect(within(first).getByText('queues')).toBeInTheDocument()
    expect(within(second).getByText('Advanced')).toBeInTheDocument()
    expect(within(second).getByText('CAP')).toBeInTheDocument()
  })
})
