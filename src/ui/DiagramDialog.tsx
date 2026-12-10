import { X } from '@phosphor-icons/react'
import { useEffect, useRef } from 'react'
import { Diagram } from '../diagram/Diagram'
import type { DiagramView } from '../diagram/diagramAt'

interface Props {
  title: string
  view: DiagramView
  onClose: () => void
}

/**
 * Full-screen diagram. Focus goes to the dialog itself (not the close button),
 * so Space and the arrow keys keep stepping through the walkthrough; Escape closes.
 */
export function DiagramDialog({ title, view, onClose }: Props) {
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null
    ref.current?.focus()
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        onClose()
      }
    }
    window.addEventListener('keydown', onKey)
    document.body.style.overflow = 'hidden'
    return () => {
      window.removeEventListener('keydown', onKey)
      document.body.style.overflow = ''
      previous?.focus()
    }
  }, [onClose])

  return (
    <div className="dialog-backdrop" onClick={onClose}>
      <div
        ref={ref}
        className="dialog"
        role="dialog"
        aria-modal="true"
        aria-label={`${title}: architecture diagram`}
        tabIndex={-1}
        onClick={(e) => e.stopPropagation()}
      >
        <header className="dialog__header">
          <h2>{title}</h2>
          <span className="dialog__hint" aria-hidden>
            <kbd>Space</kbd> / <kbd>→</kbd> keep stepping · <kbd>Esc</kbd> close
          </span>
          <button type="button" className="btn btn--ghost dialog__close" onClick={onClose}>
            <X size={18} aria-hidden /> Close
          </button>
        </header>
        <Diagram view={view} />
      </div>
    </div>
  )
}
