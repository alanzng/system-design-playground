import { MagnifyingGlass } from '@phosphor-icons/react'
import { blurIfPointer } from './blurIfPointer'

const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform)

/** Visible way into the Cmd/Ctrl+K palette (and the only one on touch screens). */
export function SearchButton({ onClick, compact = false }: { onClick: () => void; compact?: boolean }) {
  return (
    <button
      type="button"
      className={`search-btn${compact ? ' search-btn--compact' : ''}`}
      aria-label="Search problems"
      aria-keyshortcuts={isMac ? 'Meta+K' : 'Control+K'}
      onClick={(e) => {
        blurIfPointer(e)
        onClick()
      }}
    >
      <MagnifyingGlass size={18} aria-hidden />
      <span className="search-btn__label">Search problems</span>
      <kbd className="search-btn__kbd" aria-hidden>
        {isMac ? '⌘' : 'Ctrl'} K
      </kbd>
    </button>
  )
}
