import { MotionConfig } from 'motion/react'
import { useCallback, useEffect, useState } from 'react'
import { problems } from './content/problems'
import { formatHash, parseHash, type NavState } from './nav/navigation'
import { Home } from './ui/Home'
import { Walkthrough } from './ui/Walkthrough'

export default function App() {
  const [hash, setHash] = useState(() => window.location.hash)

  useEffect(() => {
    const onChange = () => setHash(window.location.hash)
    window.addEventListener('hashchange', onChange)
    return () => window.removeEventListener('hashchange', onChange)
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
        <Walkthrough problem={problems.find((p) => p.id === route.id)!} nav={route.nav} onNavigate={onNavigate} />
      ) : (
        <Home problems={problems} />
      )}
    </MotionConfig>
  )
}
