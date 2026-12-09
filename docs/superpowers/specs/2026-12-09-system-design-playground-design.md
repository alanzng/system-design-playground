# System Design Playground — Design

## Intent

A personal practice tool for system design interviews. The owner picks a
classic problem (e.g. "Design a URL Shortener") and walks through it step
by step, the way a real interview flows. At each step they think through
their own answer in their head, then click **Reveal** to compare. The
architecture diagram grows visually, one component at a time, so the
"why" of each piece is easy to see.

## Goals

- Step-by-step walkthrough per problem, following the interview order:
  1. Requirements (functional / non-functional)
  2. Capacity estimation (QPS, storage, bandwidth)
  3. API & data model
  4. High-level architecture (diagram builds up incrementally)
  5. Deep dives (the hard parts of that problem)
  6. Trade-offs & bottlenecks
- Think-then-reveal: each step shows a prompt/question first; Reveal
  shows the answer. Back/next navigation between steps.
- Animated diagram: new nodes and edges animate in as steps are
  revealed, with a short note explaining why each was added. New
  elements are highlighted; earlier ones remain visible.
- Adding a problem = writing one content file. No new UI code.
- Launch content: 3 problems — URL Shortener, Chat App (WhatsApp-style
  messaging), News Feed.

## Non-goals

- Saving the user's own answers, accounts, progress tracking, or any
  backend. Everything is static.
- Live simulations (requests flowing, cache hit/miss animation).
- User-drawn diagrams or answer editing.
- Multi-user / public learning site polish (SEO, comments, etc.).

## Anti-goals

- A slideshow where the diagram is redrawn from scratch each step — the
  growing, continuous diagram is the point.
- Content locked inside component code — problems must stay data.

## Constraints

- Runs locally with `npm run dev`; deployable as a static site to
  GitHub Pages.
- Node 26 / npm 11 available on the owner's machine.

## Approaches considered

- **A. Plain HTML + JS, no build.** Minimal setup, but hand-rolled
  animated diagrams get messy as problems grow.
- **B. React + TypeScript + Vite, problems as typed data files.**
  Content-as-data, consistent animations, free hosting. Needs Node.
- **C. Slidev (Markdown + Mermaid).** Fastest to write, but diagrams
  redraw instead of growing; feels like slides, not a practice tool.

**Chosen: B** (owner's pick) — the ongoing work is adding problems, and
B makes each one a single content file while the diagram builds up
visibly.

## Design

### Content model (one TypeScript file per problem, typed)

```ts
type Problem = {
  id: string;            // "url-shortener"
  title: string;
  summary: string;
  steps: Step[];
};

type Step = {
  phase: 'requirements' | 'estimation' | 'api-data' | 'architecture'
       | 'deep-dive' | 'tradeoffs';
  title: string;
  prompt: string;        // question shown before reveal ("What reads/writes ratio do you expect?")
  hints?: string[];      // optional, revealed one at a time before the answer
  answer: string;        // markdown, shown on Reveal
  diagram?: {            // changes applied to the cumulative diagram on Reveal
    addNodes?: Node[];   // { id, label, kind: 'client'|'lb'|'service'|'cache'|'db'|'queue'|'cdn'|'storage'|'external', x, y, note? }
    updateNodes?: Partial<Node> & { id: string }[]; // relabel / move without remove+add
    removeNodes?: string[];   // also removes every edge touching the node
    addEdges?: Edge[];   // { from, to, label? } — edge id is `${from}->${to}`
    removeEdges?: string[];   // edge ids, e.g. "app->db"
  };
};
```

Changes within one step apply in order: remove edges, remove nodes,
update nodes, add nodes, add edges. So a step can reroute a path
("app->db" becomes "app->cache" + "cache->db") or turn one DB into a
primary plus replicas. Removed elements animate out; updated nodes
animate to their new label/position. *(Builder's call.)*

A problem may contain multiple steps per phase (e.g. architecture split
into 3–4 steps so the diagram grows gradually). Node positions are given
in the content file (explicit x/y on a grid) — predictable layout beats
auto-layout for a diagram that grows.

### Screens

- **Home:** list of problems (title + summary), click to start.
- **Walkthrough:** left/top — phase progress bar (6 phases) and the
  current step's prompt; Reveal button; answer panel after reveal.
  Right/bottom — the cumulative diagram. Back / Next buttons; keyboard:
  Space/→ reveal or advance, ← back.
- **Navigation state is just `(step, revealed)`.** Every step before the
  current one counts as revealed. *(Builder's call: simple, and it
  fits a linear interview flow.)*
  - Diagram = changes from steps 1..N-1, plus step N's if `revealed`.
    It is a pure function of `(problem, step, revealed)`; no history
    is kept.
  - Space/→ on an unrevealed step reveals it. On a revealed step it
    goes to the next step, unrevealed.
  - ← on an unrevealed step goes to the previous step, shown revealed.
    On a revealed step it hides that step's answer again.
  - URL: `#/p/<id>/<step>` (unrevealed) or `#/p/<id>/<step>/r`
    (revealed). Refreshing or opening a link rebuilds the same view.
  - Highlighted as "new" = whatever the current step's diagram changes
    added or updated, shown only while that step is revealed.

### Tech

- Vite + React + TypeScript.
- Diagram: custom SVG component with Framer Motion for enter animations
  (nodes fade/scale in, edges draw in); icon per node `kind`.
- Answers rendered from markdown (react-markdown).
- Routing: hash-based (`#/p/url-shortener/3`) so GitHub Pages works
  without server config and the URL keeps the current step.
- Styling and visual design follow the ui-ux-pro-max skill; dark theme
  default suits long study sessions.
- Tests (Vitest): content files are replayed step by step and validated
  at each step: every edge's endpoints exist at that point, no duplicate
  ids, every update/remove targets something that exists, and every
  problem covers all 6 phases. The diagram function and the navigation
  transitions get unit tests.

## Left to the builder

- Exact visual design, colours, icons, responsive layout details.
- Content wording and numbers for the 3 launch problems (accurate,
  interview-standard answers).
- Project folder structure, lint/format setup, GitHub Pages workflow.
