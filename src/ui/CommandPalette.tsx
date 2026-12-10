import { ArrowRight, MagnifyingGlass } from '@phosphor-icons/react'
import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { DIFFICULTY_LABELS, type Problem } from '../content/types'
import { searchProblems } from '../search/searchProblems'

interface Props {
  problems: Problem[]
  onSelect: (p: Problem) => void
  onClose: () => void
}

/**
 * Cmd/Ctrl+K search over all problems. Focus stays in the input (combobox pattern):
 * the arrow keys move the active option, Enter opens it, Escape closes.
 * Key presses never leave the palette, so page shortcuts (Space to reveal) don't fire while typing.
 */
export function CommandPalette({ problems, onSelect, onClose }: Props) {
  const [query, setQuery] = useState('')
  const [active, setActive] = useState(0)
  const results = useMemo(() => searchProblems(problems, query), [problems, query])
  const inputRef = useRef<HTMLInputElement>(null)
  const listRef = useRef<HTMLUListElement>(null)
  const uid = useId().replace(/:/g, '')
  const optionId = (i: number) => `${uid}-opt-${i}`

  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null
    const overflow = document.body.style.overflow
    inputRef.current?.focus()
    document.body.style.overflow = 'hidden'
    return () => {
      document.body.style.overflow = overflow
      previous?.focus?.()
    }
  }, [])

  // Keep the active option visible while arrowing through a long list.
  useEffect(() => {
    listRef.current?.querySelector(`#${optionId(active)}`)?.scrollIntoView?.({ block: 'nearest' })
    // eslint-disable-next-line react-hooks/exhaustive-deps -- optionId is derived from a stable id
  }, [active])

  const onKeyDown = (e: KeyboardEvent) => {
    e.stopPropagation()
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      if (results.length === 0) return
      const step = e.key === 'ArrowDown' ? 1 : -1
      setActive((i) => (i + step + results.length) % results.length)
    } else if (e.key === 'Enter') {
      e.preventDefault()
      if (results[active]) onSelect(results[active].problem)
    } else if (e.key === 'Escape') {
      e.preventDefault()
      onClose()
    } else if (e.key.toLowerCase() === 'k' && (e.metaKey || e.ctrlKey)) {
      e.preventDefault()
      onClose()
    }
  }

  return (
    <div className="palette-backdrop" onClick={onClose}>
      <div
        className="palette"
        role="dialog"
        aria-modal="true"
        aria-label="Search problems"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={onKeyDown}
      >
        <div className="palette__search">
          <MagnifyingGlass size={20} aria-hidden />
          <input
            ref={inputRef}
            type="text"
            role="combobox"
            aria-label="Search problems"
            aria-expanded="true"
            aria-controls={`${uid}-list`}
            aria-autocomplete="list"
            aria-activedescendant={results[active] ? optionId(active) : undefined}
            placeholder="Search problems, topics, steps…"
            autoComplete="off"
            spellCheck={false}
            value={query}
            onChange={(e) => {
              setQuery(e.target.value)
              setActive(0)
            }}
          />
          <kbd className="palette__esc">Esc</kbd>
        </div>

        {results.length === 0 ? (
          <p className="palette__empty" role="status">
            No problems match “{query.trim()}”. Try a topic like <em>caching</em>, <em>queues</em> or <em>sharding</em>.
          </p>
        ) : (
          <ul ref={listRef} id={`${uid}-list`} className="palette__list" role="listbox" aria-label="Problems">
            {results.map(({ problem, matchedStep }, i) => (
              <li
                key={problem.id}
                id={optionId(i)}
                role="option"
                aria-selected={i === active}
                className="palette__option"
                onMouseMove={() => i !== active && setActive(i)}
                onClick={() => onSelect(problem)}
              >
                <span className="palette__main">
                  <span className="palette__title">{problem.title}</span>
                  <span className="palette__sub">
                    {matchedStep ? `In step: ${matchedStep}` : problem.tags.join(' · ')}
                  </span>
                </span>
                <span className={`level level--${problem.difficulty}`}>{DIFFICULTY_LABELS[problem.difficulty]}</span>
                <ArrowRight className="palette__go" size={16} aria-hidden />
              </li>
            ))}
          </ul>
        )}

        <p className="palette__foot" aria-hidden>
          <kbd>↑</kbd> <kbd>↓</kbd> move · <kbd>Enter</kbd> open · <kbd>Esc</kbd> close
        </p>
      </div>
    </div>
  )
}
