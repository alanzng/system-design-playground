import { Lightbulb } from '@phosphor-icons/react'
import { useState } from 'react'
import Markdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { PHASE_LABELS, type DiagramNode, type Step } from '../content/types'
import { blurIfPointer } from './blurIfPointer'

interface Props {
  step: Step
  index: number
  total: number
  revealed: boolean
  /** nodes added/updated by this step that carry a note (only when revealed) */
  newNodes: DiagramNode[]
}

/** Remount with key={index} so hint state resets per step. */
export function StepPanel({ step, index, total, revealed, newNodes }: Props) {
  const [hintsShown, setHintsShown] = useState(0)
  const hints = step.hints ?? []

  return (
    <section className="panel" aria-live="polite">
      <p className="panel__meta">
        <span className="chip">{PHASE_LABELS[step.phase]}</span>
        <span>
          Step {index + 1} / {total}
        </span>
      </p>
      <h2 className="panel__title">{step.title}</h2>

      <div className="prompt">
        <span className="prompt__label">Think about it</span>
        <p>{step.prompt}</p>
      </div>

      {!revealed && (
        <p className="cue">
          Think it through, then press <kbd>Space</kbd> to reveal.
        </p>
      )}

      {!revealed && hints.length > 0 && (
        <div className="hints">
          {hints.slice(0, hintsShown).map((h) => (
            <p key={h} className="hint">
              <Lightbulb size={18} weight="duotone" aria-hidden />
              {h}
            </p>
          ))}
          {hintsShown < hints.length && (
            <button type="button" className="btn btn--ghost" onClick={(e) => {
                blurIfPointer(e)
                setHintsShown((n) => n + 1)
              }}>
              Show hint ({hintsShown + 1}/{hints.length})
            </button>
          )}
        </div>
      )}

      {revealed && (
        <div className="answer">
          <Markdown remarkPlugins={[remarkGfm]}>{step.answer}</Markdown>
          {newNodes.length > 0 && (
            <div className="added">
              <h3>New or changed this step</h3>
              <ul>
                {newNodes.map((n) => (
                  <li key={n.id}>
                    <strong>{n.label}</strong>
                    <span>{n.note}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </section>
  )
}
