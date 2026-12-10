import { useEffect, useRef } from 'react'
import { PHASE_LABELS, PHASES, type Phase } from '../content/types'

export function PhaseBar({ current }: { current: Phase }) {
  const idx = PHASES.indexOf(current)
  const currentRef = useRef<HTMLLIElement>(null)

  // On narrow screens the bar scrolls sideways: keep the current phase visible.
  useEffect(() => {
    currentRef.current?.scrollIntoView?.({ block: 'nearest', inline: 'center' })
  }, [current])
  return (
    <ol className="phasebar" aria-label="Interview phases">
      {PHASES.map((p, i) => {
        const state = i < idx ? 'done' : i === idx ? 'current' : 'todo'
        return (
          <li key={p} ref={state === 'current' ? currentRef : undefined} className={`phasebar__item phasebar__item--${state}`} aria-current={state === 'current' ? 'step' : undefined}>
            <span className="phasebar__num" aria-hidden>
              {i + 1}
            </span>
            <span className="phasebar__label">{PHASE_LABELS[p]}</span>
          </li>
        )
      })}
    </ol>
  )
}
