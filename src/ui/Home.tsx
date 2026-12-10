import { ArrowRight } from '@phosphor-icons/react'
import { DIFFICULTY_LABELS, type Problem } from '../content/types'
import { formatHash } from '../nav/navigation'
import { SearchButton } from './SearchButton'

export function Home({ problems, onOpenSearch }: { problems: Problem[]; onOpenSearch?: () => void }) {
  return (
    <main className="home">
      <header className="home__header">
        <p className="eyebrow">System Design Playground</p>
        <h1>Practise the interview, one step at a time.</h1>
        <p className="home__lede">
          Pick a problem. At each step, answer in your head first, then reveal and compare. The architecture grows as you go.
        </p>
        {onOpenSearch && <SearchButton onClick={onOpenSearch} />}
      </header>

      {problems.length === 0 ? (
        <p className="home__empty">No problems yet. Add one in src/content/problems.</p>
      ) : (
        <ul className="cards">
          {problems.map((p) => (
            <li key={p.id}>
              <a className="card" href={formatHash({ name: 'problem', id: p.id, nav: { step: 0, revealed: false } })}>
                <span className={`level level--${p.difficulty}`}>{DIFFICULTY_LABELS[p.difficulty]}</span>
                <h2>{p.title}</h2>
                <p>{p.summary}</p>
                <ul className="tags" aria-label="Topics">
                  {p.tags.map((t) => (
                    <li key={t}>{t}</li>
                  ))}
                </ul>
                <span className="card__foot">
                  {p.steps.length} steps <ArrowRight size={16} aria-hidden />
                </span>
              </a>
            </li>
          ))}
        </ul>
      )}
    </main>
  )
}
