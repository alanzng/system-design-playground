import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it } from 'vitest'
import App from './App'

describe('App search shortcut', () => {
  beforeEach(() => {
    window.location.hash = '#/'
  })

  it.each([['{Meta>}k{/Meta}'], ['{Control>}k{/Control}']])('opens the palette with %s and jumps to the chosen problem', async (keys) => {
    render(<App />)
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    await userEvent.keyboard(keys)
    const input = screen.getByRole('combobox', { name: /search problems/i })
    await userEvent.type(input, 'rate limiter{Enter}')
    expect(window.location.hash).toBe('#/p/rate-limiter/1')
    expect(screen.queryByRole('combobox')).not.toBeInTheDocument()
  })

  it('opens from the search button on the home page', async () => {
    render(<App />)
    await userEvent.click(screen.getByRole('button', { name: /search problems/i }))
    expect(screen.getByRole('combobox', { name: /search problems/i })).toHaveFocus()
  })

  it('pressing the shortcut again closes it', async () => {
    render(<App />)
    await userEvent.keyboard('{Meta>}k{/Meta}')
    await userEvent.keyboard('{Meta>}k{/Meta}')
    expect(screen.queryByRole('combobox')).not.toBeInTheDocument()
  })
})
