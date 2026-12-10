import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import type { Problem } from '../content/types'
import type { NavState } from '../nav/navigation'
import { Walkthrough } from './Walkthrough'

const problem: Problem = {
  id: 'fixture',
  title: 'Fixture Problem',
  summary: 's',
  difficulty: 'beginner',
  tags: ['caching'],
  steps: [
    { phase: 'requirements', title: 'Scope', prompt: 'What must it do?', answer: 'Shorten URLs fast.' },
    {
      phase: 'architecture',
      title: 'Add a cache',
      prompt: 'Where do reads go?',
      answer: 'Through a cache.',
      diagram: { addNodes: [{ id: 'cache', label: 'Cache', kind: 'cache', x: 0, y: 0, note: 'Reads are 100x writes.' }] },
    },
    { phase: 'tradeoffs', title: 'Wrap up', prompt: 'What breaks first?', answer: 'The DB.' },
  ],
}

const setup = (nav: NavState) => {
  const onNavigate = vi.fn()
  const utils = render(<Walkthrough problem={problem} nav={nav} onNavigate={onNavigate} />)
  return { onNavigate, ...utils }
}

describe('Walkthrough', () => {
  it('shows the prompt, not the answer, then Space asks to reveal', async () => {
    const { onNavigate, rerender } = setup({ step: 0, revealed: false })
    expect(screen.getByText('What must it do?')).toBeInTheDocument()
    expect(screen.queryByText('Shorten URLs fast.')).not.toBeInTheDocument()

    await userEvent.keyboard(' ')
    expect(onNavigate).toHaveBeenCalledWith({ step: 0, revealed: true })

    rerender(<Walkthrough problem={problem} nav={{ step: 0, revealed: true }} onNavigate={onNavigate} />)
    expect(screen.getByText('Shorten URLs fast.')).toBeInTheDocument()
  })

  it('Space on a focused Reveal button navigates exactly once', async () => {
    const { onNavigate } = setup({ step: 0, revealed: false })
    screen.getByRole('button', { name: /reveal/i }).focus()
    await userEvent.keyboard(' ')
    expect(onNavigate).toHaveBeenCalledTimes(1)
  })

  it('Enter on a focused Back button navigates exactly once, backwards', async () => {
    const { onNavigate } = setup({ step: 1, revealed: false })
    screen.getByRole('button', { name: /back/i }).focus()
    await userEvent.keyboard('{Enter}')
    expect(onNavigate).toHaveBeenCalledTimes(1)
    expect(onNavigate).toHaveBeenCalledWith({ step: 0, revealed: true })
  })

  it('ArrowLeft goes back', async () => {
    const { onNavigate } = setup({ step: 1, revealed: true })
    await userEvent.keyboard('{ArrowLeft}')
    expect(onNavigate).toHaveBeenCalledWith({ step: 1, revealed: false })
  })

  it('disables Back at the start and Next at the end', () => {
    setup({ step: 0, revealed: false })
    expect(screen.getByRole('button', { name: /back/i })).toBeDisabled()
  })

  it('disables Next on the last step once revealed', () => {
    setup({ step: 2, revealed: true })
    expect(screen.getByRole('button', { name: /next/i })).toBeDisabled()
  })

  it('shows a newly added node and its note when revealed', () => {
    setup({ step: 1, revealed: true })
    expect(within(screen.getByRole('img', { name: /architecture diagram/i })).getByText('Cache')).toBeInTheDocument()
    expect(screen.getByText('Reads are 100x writes.')).toBeInTheDocument()
  })

  it('hides them before reveal and shows the empty diagram hint', () => {
    setup({ step: 1, revealed: false })
    expect(screen.queryByText('Cache')).not.toBeInTheDocument()
    expect(screen.queryByText('Reads are 100x writes.')).not.toBeInTheDocument()
    expect(screen.getByText('The architecture will appear here as you reveal steps.')).toBeInTheDocument()
  })

  it('reveals hints one at a time', async () => {
    const withHints: Problem = { ...problem, steps: [{ ...problem.steps[0], hints: ['Think reads.', 'Think writes.'] }, ...problem.steps.slice(1)] }
    render(<Walkthrough problem={withHints} nav={{ step: 0, revealed: false }} onNavigate={() => {}} />)
    expect(screen.queryByText('Think reads.')).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: /show hint/i }))
    expect(screen.getByText('Think reads.')).toBeInTheDocument()
    expect(screen.queryByText('Think writes.')).not.toBeInTheDocument()
  })

  it('scrolls to the top when the step changes, not when only revealing', () => {
    const scrollTo = vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
    const { rerender, onNavigate } = setup({ step: 0, revealed: false })
    scrollTo.mockClear()
    rerender(<Walkthrough problem={problem} nav={{ step: 0, revealed: true }} onNavigate={onNavigate} />)
    expect(scrollTo).not.toHaveBeenCalled()
    rerender(<Walkthrough problem={problem} nav={{ step: 1, revealed: false }} onNavigate={onNavigate} />)
    expect(scrollTo).toHaveBeenCalledTimes(1)
    scrollTo.mockRestore()
  })

  it('after a mouse click on Back, Space goes forward instead of pressing Back again', async () => {
    const { onNavigate } = setup({ step: 1, revealed: true })
    const back = screen.getByRole('button', { name: /back/i })
    await userEvent.click(back)
    expect(onNavigate).toHaveBeenLastCalledWith({ step: 1, revealed: false })
    expect(document.activeElement).not.toBe(back)
    await userEvent.keyboard(' ')
    expect(onNavigate).toHaveBeenLastCalledWith({ step: 2, revealed: false })
  })

  it('shows overall progress as a progress bar', () => {
    setup({ step: 1, revealed: false })
    const bar = screen.getByRole('progressbar', { name: /progress/i })
    expect(bar).toHaveAttribute('aria-valuenow', '1')
    expect(bar).toHaveAttribute('aria-valuemax', '3')
    expect(bar).toHaveAttribute('aria-valuetext', 'Step 2 of 3, not revealed')
  })

  it('counts a revealed step as done in the progress bar', () => {
    setup({ step: 1, revealed: true })
    expect(screen.getByRole('progressbar', { name: /progress/i })).toHaveAttribute('aria-valuenow', '2')
  })

  it('shows a think-first cue only before reveal', () => {
    const { rerender, onNavigate } = setup({ step: 0, revealed: false })
    expect(screen.getByText(/think it through, then press/i)).toBeInTheDocument()
    rerender(<Walkthrough problem={problem} nav={{ step: 0, revealed: true }} onNavigate={onNavigate} />)
    expect(screen.queryByText(/think it through, then press/i)).not.toBeInTheDocument()
  })

  it('scrolls the current phase into view', () => {
    const spy = vi.fn()
    Element.prototype.scrollIntoView = spy
    setup({ step: 1, revealed: false })
    const current = within(screen.getByRole('list', { name: /interview phases/i })).getByText('Architecture').closest('li')!
    expect(spy.mock.contexts).toContain(current)
  })

  it('opens the diagram full screen and closes it with Escape', async () => {
    setup({ step: 1, revealed: true })
    await userEvent.click(screen.getByRole('button', { name: /expand diagram/i }))
    const dialog = screen.getByRole('dialog', { name: /architecture/i })
    expect(within(dialog).getByText('Cache')).toBeInTheDocument()
    await userEvent.keyboard('{Escape}')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('keeps stepping with the arrow keys while the diagram is expanded', async () => {
    const { onNavigate } = setup({ step: 2, revealed: false })
    await userEvent.click(screen.getByRole('button', { name: /expand diagram/i }))
    onNavigate.mockClear()
    await userEvent.keyboard('{ArrowRight}')
    expect(onNavigate).toHaveBeenCalledWith({ step: 2, revealed: true })
  })

  it('has no expand button while the diagram is empty', () => {
    setup({ step: 0, revealed: false })
    expect(screen.queryByRole('button', { name: /expand diagram/i })).not.toBeInTheDocument()
  })
})
