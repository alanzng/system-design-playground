import { DIFFICULTY_LABELS, type Problem } from '../content/types'

export interface SearchResult {
  problem: Problem
  /** Set when a query word was only found in a step title: tells the user why this problem matched. */
  matchedStep?: string
}

// How much a match in each field counts. A title hit should beat a passing mention in a summary.
const WEIGHT = { title: 10, tag: 6, difficulty: 4, summary: 2, step: 1 }

/**
 * Every query word must appear somewhere in the problem (title, tags, difficulty, summary or a step title).
 * Results are ranked by where the words matched; ties keep the original order.
 */
export function searchProblems(problems: Problem[], query: string): SearchResult[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  if (words.length === 0) return problems.map((problem) => ({ problem }))

  const scored: { result: SearchResult; score: number; index: number }[] = []
  problems.forEach((problem, index) => {
    const title = problem.title.toLowerCase()
    const tags = problem.tags.map((t) => t.toLowerCase())
    const difficulty = DIFFICULTY_LABELS[problem.difficulty].toLowerCase()
    const summary = problem.summary.toLowerCase()
    let score = 0
    let matchedStep: string | undefined

    for (const word of words) {
      let best = 0
      if (title.includes(word)) best = WEIGHT.title + (title.split(/\W+/).some((w) => w.startsWith(word)) ? 3 : 0)
      else if (tags.some((t) => t.includes(word))) best = WEIGHT.tag
      else if (difficulty.includes(word)) best = WEIGHT.difficulty
      else if (summary.includes(word)) best = WEIGHT.summary
      else {
        const step = problem.steps.find((s) => s.title.toLowerCase().includes(word))
        if (step) {
          best = WEIGHT.step
          matchedStep ??= step.title
        }
      }
      if (best === 0) return
      score += best
    }
    scored.push({ result: { problem, matchedStep }, score, index })
  })

  return scored.sort((a, b) => b.score - a.score || a.index - b.index).map((s) => s.result)
}
