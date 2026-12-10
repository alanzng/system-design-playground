import { render } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Diagram } from './Diagram'
import type { DiagramView } from './diagramAt'

const view = (highlighted: string[]): DiagramView => ({
  nodes: [
    { id: 'a', label: 'A', kind: 'client', x: 0, y: 0 },
    { id: 'b', label: 'B', kind: 'service', x: 1, y: 0 },
    { id: 'c', label: 'C', kind: 'db', x: 4, y: 0 },
  ],
  edges: [],
  highlighted: new Set(highlighted),
})

describe('Diagram', () => {
  afterEach(() => vi.restoreAllMocks())

  function overflowing() {
    // The box is 300px wide; the svg is drawn at 1:1 scale, so it is wider and scrolls.
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(300)
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(200)
    vi.spyOn(HTMLElement.prototype, 'scrollWidth', 'get').mockReturnValue(1400)
    vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockReturnValue(200)
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
      const width = this.tagName.toLowerCase() === 'svg' ? 1360 : 300
      return { left: 0, top: 0, width, height: 140, right: width, bottom: 140, x: 0, y: 0, toJSON: () => ({}) }
    })
    const scrollTo = vi.fn()
    Element.prototype.scrollTo = scrollTo as unknown as typeof Element.prototype.scrollTo
    return scrollTo
  }

  it('scrolls an overflowing diagram so the highlighted nodes are in view', () => {
    const scrollTo = overflowing()
    render(<Diagram view={view(['c'])} />)
    // viewBox starts at x = -40; node c's centre is 4 * 270 + 100 = 1180, i.e. 1220 into the svg.
    // Centred in a 300px box: 1220 - 150 = 1070.
    expect(scrollTo).toHaveBeenCalledWith(expect.objectContaining({ left: 1070 }))
  })

  it('does not scroll when nothing is highlighted', () => {
    const scrollTo = overflowing()
    render(<Diagram view={view([])} />)
    expect(scrollTo).not.toHaveBeenCalled()
  })
})
