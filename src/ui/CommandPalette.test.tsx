import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Problem } from '../content/types'
import { CommandPalette } from './CommandPalette'

const p = (id: string, title: string, tags: string[], stepTitle = 'Intro'): Problem => ({
  id,
  title,
  summary: 'summary',
  difficulty: 'beginner',
  tags,
  steps: [{ phase: 'requirements', title: stepTitle, prompt: 'p', answer: 'a' }],
})

const problems = [
  p('limiter', 'Design a Rate Limiter', ['Redis']),
  p('chat', 'Design a Chat App', ['WebSockets']),
  p('cache', 'Design a Distributed Cache', ['replication'], 'Shard with consistent hashing'),
]

const setup = () => {
  const onSelect = vi.fn()
  const onClose = vi.fn()
  render(<CommandPalette problems={problems} onSelect={onSelect} onClose={onClose} />)
  const input = screen.getByRole('combobox', { name: /search problems/i })
  return { onSelect, onClose, input }
}

const options = () => screen.getAllByRole('option')

describe('CommandPalette', () => {
  afterEach(() => vi.restoreAllMocks())

  it('focuses the search box and lists every problem', () => {
    const { input } = setup()
    expect(input).toHaveFocus()
    expect(options()).toHaveLength(3)
    expect(options()[0]).toHaveAttribute('aria-selected', 'true')
  })

  it('filters as you type and says which step matched', async () => {
    const { input } = setup()
    await userEvent.type(input, 'consistent')
    expect(options()).toHaveLength(1)
    expect(within(options()[0]).getByText('Design a Distributed Cache')).toBeInTheDocument()
    expect(within(options()[0]).getByText(/shard with consistent hashing/i)).toBeInTheDocument()
  })

  it('moves the active option with the arrow keys and opens it with Enter', async () => {
    const { input, onSelect } = setup()
    await userEvent.keyboard('{ArrowUp}')
    expect(options()[2]).toHaveAttribute('aria-selected', 'true') // wraps to the last
    await userEvent.keyboard('{ArrowDown}{ArrowDown}')
    expect(options()[1]).toHaveAttribute('aria-selected', 'true')
    expect(input).toHaveAttribute('aria-activedescendant', options()[1].id)
    await userEvent.keyboard('{Enter}')
    expect(onSelect).toHaveBeenCalledWith(problems[1])
  })

  it('resets to the first result when the query changes', async () => {
    const { input, onSelect } = setup()
    await userEvent.keyboard('{ArrowDown}')
    await userEvent.type(input, 'design')
    expect(options()[0]).toHaveAttribute('aria-selected', 'true')
    await userEvent.keyboard('{Enter}')
    expect(onSelect).toHaveBeenCalledWith(problems[0])
  })

  it('opens a result when clicked', async () => {
    const { onSelect } = setup()
    await userEvent.click(screen.getByText('Design a Chat App'))
    expect(onSelect).toHaveBeenCalledWith(problems[1])
  })

  it('closes with Escape or a click outside', async () => {
    const { onClose } = setup()
    await userEvent.keyboard('{Escape}')
    expect(onClose).toHaveBeenCalledTimes(1)
    await userEvent.click(document.querySelector('.palette-backdrop')!)
    expect(onClose).toHaveBeenCalledTimes(2)
  })

  it('suggests what to try when nothing matches, and Enter does nothing', async () => {
    const { input, onSelect } = setup()
    await userEvent.type(input, 'blockchain{Enter}')
    expect(screen.queryAllByRole('option')).toHaveLength(0)
    expect(screen.getByText(/no problems match/i)).toBeInTheDocument()
    expect(onSelect).not.toHaveBeenCalled()
  })

  it('keeps typed keys away from page shortcuts (Space must not reveal a step)', async () => {
    const onWindowKey = vi.fn()
    window.addEventListener('keydown', onWindowKey)
    const { input } = setup()
    await userEvent.type(input, 'a b{ArrowLeft}{Escape}')
    window.removeEventListener('keydown', onWindowKey)
    expect(onWindowKey).not.toHaveBeenCalled()
  })
})
