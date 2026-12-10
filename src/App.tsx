import { MotionConfig } from 'motion/react'
import { useCallback, useEffect, useState } from 'react'
import { problems } from './content/problems'
import type { Problem } from './content/types'
import { formatHash, parseHash, type NavState } from './nav/navigation'
import { CommandPalette } from './ui/CommandPalette'
import { Home } from './ui/Home'
import { Walkthrough } from './ui/Walkthrough'

export default function App() {
  const [hash, setHash] = useState(() => window.location.hash)

  useEffect(() => {
    const onChange = () => setHash(window.location.hash)
    window.addEventListener('hashchange', onChange)
    return () => window.removeEventListener('hashchange', onChange)
  }, [])

  const [searching, setSearching] = useState(false)
  const openSearch = useCallback(() => setSearching(true), [])
  const closeSearch = useCallback(() => setSearching(false), [])
  const openProblem = useCallback((p: Problem) => {
    setSearching(false)
    window.location.hash = formatHash({ name: 'problem', id: p.id, nav: { step: 0, revealed: false } })
  }, [])

  // Cmd+K (Mac) / Ctrl+K opens search from anywhere; inside the palette it closes it.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() === 'k' && (e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey) {
        e.preventDefault()
        setSearching((open) => !open)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const route = parseHash(hash, problems)
  const canonical = formatHash(route)

  // Normalise bad or clamped URLs so the address bar always matches the view.
  useEffect(() => {
    if (hash !== canonical) window.history.replaceState(null, '', canonical)
  }, [hash, canonical])

  const problemId = route.name === 'problem' ? route.id : null
  const onNavigate = useCallback(
    (nav: NavState) => {
      if (problemId) window.location.hash = formatHash({ name: 'problem', id: problemId, nav })
    },
    [problemId],
  )

  useEffect(() => {
    const p = problems.find((x) => x.id === problemId)
    document.title = p ? `${p.title} · System Design Playground` : 'System Design Playground'
  }, [problemId])

  return (
    <MotionConfig reducedMotion="user">
      {route.name === 'problem' ? (
        <Walkthrough
          problem={problems.find((p) => p.id === route.id)!}
          nav={route.nav}
          onNavigate={onNavigate}
          onOpenSearch={openSearch}
        />
      ) : (
        <Home problems={problems} onOpenSearch={openSearch} />
      )}
      {searching && <CommandPalette problems={problems} onSelect={openProblem} onClose={closeSearch} />}
    </MotionConfig>
  )
}
