import { ArrowLeft, ArrowRight, ArrowsOut, Eye, House } from '@phosphor-icons/react'
import { useCallback, useEffect, useState } from 'react'
import type { Problem } from '../content/types'
import { Diagram } from '../diagram/Diagram'
import { diagramAt } from '../diagram/diagramAt'
import { canNext, canPrev, next, prev, type NavState } from '../nav/navigation'
import { blurIfPointer } from './blurIfPointer'
import { DiagramDialog } from './DiagramDialog'
import { PhaseBar } from './PhaseBar'
import { SearchButton } from './SearchButton'
import { StepPanel } from './StepPanel'

interface Props {
  problem: Problem
  nav: NavState
  onNavigate: (n: NavState) => void
  onOpenSearch?: () => void
}

const isTyping = (t: EventTarget | null) =>
  t instanceof HTMLElement && (t.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName))

/** Space/Enter on a focused button or link is left to the browser, which clicks it once. */
const isActivatable = (t: EventTarget | null) => t instanceof HTMLElement && t.closest('button, a') !== null

export function Walkthrough({ problem, nav, onNavigate, onOpenSearch }: Props) {
  const total = problem.steps.length
  const step = problem.steps[nav.step]
  const view = diagramAt(problem, nav.step, nav.revealed)
  const newNodes = view.nodes.filter((n) => view.highlighted.has(n.id) && n.note)
  const done = nav.step + (nav.revealed ? 1 : 0)
  const [expanded, setExpanded] = useState(false)
  const closeExpanded = useCallback(() => setExpanded(false), [])

  // New step: start at its prompt (matters on phones, where the page is one long column).
  useEffect(() => {
    window.scrollTo({ top: 0 })
  }, [nav.step])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || isTyping(e.target)) return
      const forward = e.key === 'ArrowRight' || ((e.key === ' ' || e.key === 'Enter') && !isActivatable(e.target))
      if (forward) {
        e.preventDefault()
        if (canNext(nav, total)) onNavigate(next(nav, total))
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault()
        if (canPrev(nav)) onNavigate(prev(nav))
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [nav, total, onNavigate])

  return (
    <div className="walkthrough">
      <header className="topbar">
        <a href="#/" className="topbar__home">
          <House size={20} weight="duotone" aria-hidden />
          <span>All problems</span>
        </a>
        <h1 className="topbar__title">{problem.title}</h1>
        {onOpenSearch && <SearchButton onClick={onOpenSearch} compact />}
      </header>

      <PhaseBar current={step.phase} />
      <div
        className="progress"
        role="progressbar"
        aria-label="Walkthrough progress"
        aria-valuemin={0}
        aria-valuemax={total}
        aria-valuenow={done}
        aria-valuetext={`Step ${nav.step + 1} of ${total}, ${nav.revealed ? 'revealed' : 'not revealed'}`}
      >
        <div className="progress__fill" style={{ transform: `scaleX(${done / total})` }} />
      </div>

      <main className="walkthrough__body">
        <StepPanel key={nav.step} step={step} index={nav.step} total={total} revealed={nav.revealed} newNodes={newNodes} />
        <div className="diagram-wrap">
          <Diagram view={view} />
          {view.nodes.length > 0 && (
            <button
              type="button"
              className="btn btn--ghost diagram-wrap__expand"
              onClick={(e) => {
                blurIfPointer(e)
                setExpanded(true)
              }}
            >
              <ArrowsOut size={18} aria-hidden /> Expand diagram
            </button>
          )}
        </div>
      </main>

      {expanded && <DiagramDialog title={problem.title} view={view} onClose={closeExpanded} />}

      <nav className="controls" aria-label="Step navigation">
        <button type="button" className="btn btn--secondary" disabled={!canPrev(nav)} onClick={(e) => {
            blurIfPointer(e)
            onNavigate(prev(nav))
          }}>
          <ArrowLeft size={18} aria-hidden /> Back
        </button>
        <span className="controls__hint" aria-hidden>
          <kbd>Space</kbd> / <kbd>→</kbd> next · <kbd>←</kbd> back
        </span>
        <button type="button" className="btn btn--primary" disabled={!canNext(nav, total)} onClick={(e) => {
            blurIfPointer(e)
            onNavigate(next(nav, total))
          }}>
          {nav.revealed ? (
            <>
              Next <ArrowRight size={18} aria-hidden />
            </>
          ) : (
            <>
              <Eye size={18} aria-hidden /> Reveal
            </>
          )}
        </button>
      </nav>
    </div>
  )
}
