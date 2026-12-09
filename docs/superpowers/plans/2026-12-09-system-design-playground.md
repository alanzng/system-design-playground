# System Design Playground Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A static web app for practising system design interviews: pick a problem, step through it think-then-reveal, and watch the architecture diagram grow.

**Architecture:** Problems are typed data files. Two pure functions do the core work: `diagramAt(problem, step, revealed)` replays diagram changes into the current diagram, and the navigation functions move between `(step, revealed)` states that are mirrored in the URL hash. React components only render what those return.

**Tech Stack:** Vite, React 19, TypeScript (strict), Framer Motion (`motion` package), react-markdown + remark-gfm, Vitest + @testing-library/react + jsdom.

**Spec:** `docs/superpowers/specs/2026-12-09-system-design-playground-design.md`

## Global Constraints

- Fully static. No backend, no storage of user answers, no accounts.
- Hash routing: `#/` home, `#/p/<id>/<step>` unrevealed, `#/p/<id>/<step>/r` revealed. `<step>` is 1-based in the URL and 0-based in code.
- Every step before the current one counts as revealed.
- Order of changes within one step: removeEdges → removeNodes (also drops their edges) → updateNodes → addNodes → addEdges.
- Edge id is always `${from}->${to}`.
- Six phases, in this order: `requirements`, `estimation`, `api-data`, `architecture`, `deep-dive`, `tradeoffs`.
- Dark theme by default. Visual design follows the `ui-ux-pro-max` skill.
- Vite `base: './'` so the build works under a GitHub Pages sub-path.
- Commit messages follow Conventional Commits.

## Review Focus

1. **Bad or stale URL** (unknown problem id, step 0, step past the end, junk after it): show home for an unknown id, clamp the step into range. Never a blank screen. *Tested in Task 3.*
2. **Ends of the walkthrough**: ← on step 1 while unrevealed and →/Space on the last step while revealed do nothing, and the buttons are disabled. *Tested in Task 3.*
3. **Space while a button has focus** must not fire twice (the keydown handler plus the button's native click). *Tested in Task 4.*
4. **Steps with no `diagram`** (requirements, estimation): the diagram keeps its last state and nothing is highlighted. Before any architecture step it shows an empty-state hint. *Tested in Tasks 1 and 4.*
5. **Content mistakes** such as an edge pointing at a node removed two steps earlier, or a duplicate id: caught by the validator test over every problem, never discovered at runtime. *Tested in Task 2.*

---

## File Structure

```
package.json, vite.config.ts, tsconfig*.json, index.html
src/
  main.tsx, App.tsx, styles.css
  content/
    types.ts                  — Problem, Step, Phase, DiagramNode, DiagramEdge, DiagramChange, NodeKind
    validate.ts               — validateProblem()
    validate.test.ts          — fixture tests + runs validator over every real problem
    problems/index.ts         — export const problems: Problem[]
    problems/url-shortener.ts, chat-app.ts, news-feed.ts
  diagram/
    diagramAt.ts              — applyChange(), diagramAt()
    diagramAt.test.ts
    Diagram.tsx               — SVG render + animation
    nodeIcons.tsx             — icon per NodeKind
  nav/
    navigation.ts             — NavState, next(), prev(), parseHash(), formatHash()
    navigation.test.ts
  ui/
    Home.tsx, Walkthrough.tsx, PhaseBar.tsx, StepPanel.tsx
    Walkthrough.test.tsx
.github/workflows/deploy.yml
README.md
```

---

### Task 1: Scaffold, content types and diagram engine

**Files:**
- Create: the project scaffold (`npm create vite@latest . -- --template react-ts`, then add deps), `src/content/types.ts`, `src/diagram/diagramAt.ts`
- Test: `src/diagram/diagramAt.test.ts`

**Interfaces:**
- Produces (`types.ts`):
  ```ts
  export type Phase = 'requirements'|'estimation'|'api-data'|'architecture'|'deep-dive'|'tradeoffs';
  export const PHASES: Phase[];          // in the order above
  export const PHASE_LABELS: Record<Phase, string>; // "Requirements", "Estimation", "API & Data", "Architecture", "Deep Dive", "Trade-offs"
  export type NodeKind = 'client'|'lb'|'service'|'cache'|'db'|'queue'|'cdn'|'storage'|'external';
  export interface DiagramNode { id: string; label: string; kind: NodeKind; x: number; y: number; note?: string }
  export interface DiagramEdge { from: string; to: string; label?: string }
  export interface DiagramChange {
    addNodes?: DiagramNode[];
    updateNodes?: (Partial<DiagramNode> & { id: string })[];
    removeNodes?: string[];
    addEdges?: DiagramEdge[];
    removeEdges?: string[];
  }
  export interface Step { phase: Phase; title: string; prompt: string; hints?: string[]; answer: string; diagram?: DiagramChange }
  export interface Problem { id: string; title: string; summary: string; steps: Step[] }
  export const edgeId: (e: DiagramEdge) => string;  // `${from}->${to}`
  ```
- Produces (`diagramAt.ts`):
  ```ts
  export interface DiagramState { nodes: DiagramNode[]; edges: DiagramEdge[] } // insertion order kept
  export interface DiagramView extends DiagramState { highlighted: Set<string> } // node ids + edge ids
  export function applyChange(state: DiagramState, change: DiagramChange): DiagramState; // pure, does not mutate
  export function diagramAt(problem: Problem, step: number, revealed: boolean): DiagramView;
  ```
  `highlighted` = ids added or updated by step `step`'s change, only when `revealed`, otherwise empty.

- [ ] **Step 1: Scaffold.** Vite react-ts template into the repo root. Add `motion react-markdown remark-gfm` and dev deps `vitest @testing-library/react @testing-library/user-event @testing-library/jest-dom jsdom`. Set `base: './'` and the Vitest `environment: 'jsdom'` in `vite.config.ts`. Add the `"test": "vitest run"` script. Delete the template's demo content. Add `.gitignore` (`node_modules`, `dist`).
- [ ] **Step 2: Write failing tests** in `diagramAt.test.ts`, using a small inline fixture problem:
  - `applyChange adds nodes and edges`
  - `removeNodes also removes edges touching the node`: remove `db` → `app->db` is gone, `lb->app` stays
  - `removeEdges then addEdges reroutes a path`: `app->db` becomes `app->cache` + `cache->db`
  - `updateNodes changes label and position, keeps the rest`
  - `applyChange does not mutate its input`
  - `diagramAt unrevealed applies steps 0..step-1 only`
  - `diagramAt revealed applies steps 0..step and highlights that step's added/updated ids`
  - `diagramAt on a step with no diagram returns previous state, empty highlight`
- [ ] **Step 3:** Run `npm test`. Expected: FAIL (module not found).
- [ ] **Step 4:** Implement `types.ts` and `diagramAt.ts` per the interfaces, applying changes in the Global Constraints order.
- [ ] **Step 5:** Run `npm test` and `npx tsc -b`. Expected: all pass, no type errors.
- [ ] **Step 6: Commit** `feat(diagram): add content types and diagram replay engine`

---

### Task 2: Content validator

**Files:**
- Create: `src/content/validate.ts`, `src/content/problems/index.ts` (exports `problems: Problem[] = []` for now)
- Test: `src/content/validate.test.ts`

**Interfaces:**
- Consumes: `types.ts`, `applyChange` (Task 1)
- Produces: `export function validateProblem(p: Problem): string[]`. Returns error messages, each prefixed `"<problemId> step <n>: "` (1-based n). An empty array means valid.

Rules, checked by replaying the steps with `applyChange`:
1. `problem.id` matches `/^[a-z0-9-]+$/`; at least one step.
2. Each of the 6 phases appears at least once, and phases never go backwards in `PHASES` order.
3. `addNodes`: id not already present. `addEdges`: both endpoints exist after this step's removes/updates/adds, and the edge id isn't already present.
4. `updateNodes` / `removeNodes` / `removeEdges`: target exists at that point.
5. No two nodes in the same state share the same `(x, y)`.
6. `title`, `prompt` and `answer` are non-empty.

- [ ] **Step 1: Write failing tests**: one valid fixture → `[]`; one fixture per rule that breaks only that rule → an array containing an error matching the rule (e.g. `/edge app->db.*missing node db/`). Also a `describe.each(problems)` block asserting `validateProblem(p)` equals `[]` and that problem ids are unique across `problems`.
- [ ] **Step 2:** Run `npm test`. Expected: FAIL.
- [ ] **Step 3:** Implement `validateProblem`.
- [ ] **Step 4:** Run `npm test`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(content): validate problem files step by step`

---

### Task 3: Navigation and hash routing

**Files:**
- Create: `src/nav/navigation.ts`
- Test: `src/nav/navigation.test.ts`

**Interfaces:**
- Produces:
  ```ts
  export interface NavState { step: number; revealed: boolean } // step 0-based
  export function next(s: NavState, total: number): NavState;
  export function prev(s: NavState): NavState;
  export function canNext(s: NavState, total: number): boolean;
  export function canPrev(s: NavState): boolean;
  export type Route = { name: 'home' } | { name: 'problem'; id: string; nav: NavState };
  export function parseHash(hash: string, problems: Problem[]): Route;
  export function formatHash(r: Route): string; // '#/' or '#/p/<id>/<step+1>' plus '/r' when revealed
  ```

- [ ] **Step 1: Write failing tests:**
  - `next` reveals an unrevealed step: `{0,false}` → `{0,true}`; advances a revealed step: `{0,true}` → `{1,false}`; on the last step while revealed it returns the same state.
  - `prev` hides a revealed step: `{2,true}` → `{2,false}`; on an unrevealed step it goes back to the previous step, revealed: `{2,false}` → `{1,true}`; `{0,false}` stays the same.
  - `canNext` and `canPrev` match those edges.
  - `parseHash`: `''`, `'#/'` and junk → home; `'#/p/url-shortener/3'` → step 2, unrevealed; `'#/p/url-shortener/3/r'` → revealed; unknown id → home; `'#/p/url-shortener/0'` → step 0; `'/999'` → last step; non-numeric step → step 0.
  - `formatHash(parseHash(x))` round-trips for valid hashes.
- [ ] **Step 2:** Run `npm test`. Expected: FAIL.
- [ ] **Step 3:** Implement. Tests use an inline fixture problem list, not the real content.
- [ ] **Step 4:** Run `npm test`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(nav): add step/reveal navigation and hash routing`

---

### Task 4: UI (home, walkthrough, animated diagram)

**Before starting:** invoke the `ui-ux-pro-max` skill and pick the palette, type and spacing from it. Dark theme, a developer-tool feel, and good contrast for long reading.

**Files:**
- Create: `src/App.tsx`, `src/styles.css`, `src/ui/Home.tsx`, `src/ui/Walkthrough.tsx`, `src/ui/PhaseBar.tsx`, `src/ui/StepPanel.tsx`, `src/diagram/Diagram.tsx`, `src/diagram/nodeIcons.tsx`
- Test: `src/ui/Walkthrough.test.tsx`

**Interfaces:**
- Consumes: `diagramAt`, `DiagramView` (Task 1); `problems` (Task 2); everything in `navigation.ts` (Task 3)
- Produces:
  - `<Diagram view={DiagramView} />`
  - `<Walkthrough problem={Problem} nav={NavState} onNavigate={(n: NavState) => void} />`
  - `App` owns routing: it reads `location.hash` and listens to `hashchange`. `onNavigate` writes `formatHash(...)`. The hash is the single source of truth.

Behaviour:
- **Home:** one card per problem (title, summary, step count) linking to `#/p/<id>/1`.
- **Walkthrough layout:** a header with the problem title and a home link. `PhaseBar` shows the 6 phases with the current one active and earlier ones done. `StepPanel` shows "Step n / total", the title and the prompt. Hints are revealed one at a time with a "Show hint" button (local state, reset on step change). After Reveal it shows the answer as markdown, then an "Added this step" list of the highlighted nodes that have a `note`. The diagram goes beside the panel at ≥1024px and below it on narrower screens.
- **Buttons:** Back (`prev`) and Reveal/Next (label "Reveal" when unrevealed, "Next →" when revealed), disabled per `canPrev` / `canNext`.
- **Keyboard** (on `window`): Space, Enter and → do `next`; ← does `prev`. Ignore events from inputs, and call `preventDefault` so a focused button doesn't also fire a click.
- **Diagram:** SVG. Node box 150×56 at pixel `(x*190, y*120)`. viewBox fitted to the node bounds plus 40px padding, scaled to the container width. Edges are straight lines between box borders, with an arrowhead and an optional label at the midpoint. Use `AnimatePresence`: nodes fade and scale in or out, edges draw in with `pathLength`, and updated nodes animate their position. Highlighted elements get an accent outline/glow. With no nodes, show "The architecture will appear here as you reveal steps." Respect `prefers-reduced-motion`.

- [ ] **Step 1: Write failing tests** (render with a fixture problem of 3 steps, with step 2 adding a node labelled `Cache` that has a note):
  - Shows the prompt and not the answer at first; pressing Space reveals the answer (`onNavigate` called with `{0,true}`; re-render with that nav and the answer text is visible).
  - Pressing Space while the Reveal button has focus calls `onNavigate` exactly once.
  - Back is disabled at `{0,false}`; Next is disabled at `{2,true}`.
  - At `{1,true}` the diagram contains the text `Cache` and the "Added this step" list shows its note; at `{1,false}` neither is shown.
  - With no nodes, the empty-state text is shown.
- [ ] **Step 2:** Run `npm test`. Expected: FAIL.
- [ ] **Step 3:** Implement the components and styles.
- [ ] **Step 4:** Run `npm test` and `npm run build`. Expected: PASS, and the build succeeds.
- [ ] **Step 5: Manual check:** add a temporary 4-step demo problem to `problems/index.ts`, run `npm run dev`, step through it, and screenshot at desktop and mobile widths using the `run` skill. Check that animations play, highlights move, refresh keeps the view, and Back un-reveals. Remove the demo problem.
- [ ] **Step 6: Commit** `feat(ui): add home page and step-by-step walkthrough with animated diagram`

---

### Tasks 5–7: Launch content (one task per problem)

Each task creates one file in `src/content/problems/`, adds it to `problems` in `index.ts`, then runs `npm test` (the validator test must pass) and checks it in `npm run dev`. Commit as `feat(content): add <problem> walkthrough`.

Content requirements for every problem:
- 12–18 steps covering all 6 phases. Architecture is spread over at least 3 steps so the diagram grows one piece at a time.
- At least one step uses `updateNodes`, `removeNodes` or `removeEdges` to evolve the design, not just add to it.
- Prompts are questions the candidate should answer ("What's the read:write ratio, and what does it imply?"). Answers are concise markdown with concrete numbers and the reasoning behind them. Each new node has a `note` saying why it's there.
- Estimation uses explicit assumptions and shows the arithmetic.

**Task 5: `url-shortener.ts`** must cover: 100:1 read-heavy traffic; 7-char base62 keys and the keyspace maths; key generation (hash + collision handling vs counter/ticket server vs pre-generated key service) with the choice justified; 301 vs 302 redirects; cache in front of the DB (reroute `app->db` through the cache); NoSQL key-value store; analytics via a queue; expiry and cleanup.

**Task 6: `chat-app.ts`** (1:1 + small groups, WhatsApp-style) must cover: WebSocket gateway and connection registry; message flow, IDs and ordering per conversation; message store (wide-column, partitioned by conversation); offline delivery via push notifications; sent/delivered/read receipts; presence service; group fan-out; media via object storage + CDN.

**Task 7: `news-feed.ts`** must cover: post service and the social graph; fan-out-on-write vs fan-out-on-read; a hybrid approach for celebrity accounts (an evolving step); feed cache per user; ranking; media + CDN; pagination with cursors.

---

### Task 8: Deploy and README

**Files:**
- Create: `.github/workflows/deploy.yml`, `README.md`

- [ ] **Step 1:** Workflow on push to `main`: Node 22, `npm ci`, `npm test`, `npm run build`, then deploy `dist/` with `actions/upload-pages-artifact` + `actions/deploy-pages`.
- [ ] **Step 2:** README: what it is, `npm install && npm run dev`, how to add a problem (copy an existing file, the schema and the change order from `types.ts`, then run `npm test` to validate), and how to enable Pages (Settings → Pages → Source: GitHub Actions).
- [ ] **Step 3:** Run `npm test && npm run build`. Expected: PASS.
- [ ] **Step 4: Commit** `ci: deploy to github pages` and `docs: add readme` (two commits).
