# System Design Playground

Practise system design interviews one step at a time. Pick a problem, think through each step in your head, then **reveal** the answer and compare. The architecture diagram grows as you go, so you can see why each component is there.

Each walkthrough follows the usual interview order:

1. Requirements
2. Estimation
3. API & data model
4. Architecture
5. Deep dives
6. Trade-offs

Problems included: **URL Shortener**, **Rate Limiter**, **Notification System**, **Search Autocomplete**, **Chat App**, **News Feed**, **Web Crawler**, **Distributed Cache**, **Key-Value Store**.

## Run it

```bash
npm install
npm run dev      # http://localhost:5173
npm test         # unit tests + validates every problem file
npm run build    # static site in dist/
```

**Keys:** <kbd>Space</kbd> / <kbd>→</kbd> reveal or go to the next step, <kbd>←</kbd> go back. <kbd>⌘</kbd> <kbd>K</kbd> (<kbd>Ctrl</kbd> <kbd>K</kbd> on Windows/Linux) searches problems by name, topic or step. The URL keeps your place (`#/p/<problem>/<step>`, plus `/r` once revealed), so you can refresh or bookmark a step.

## Add a problem

1. Copy one of the files in [src/content/problems/](src/content/problems/), for example `url-shortener.ts`, and give it a new `id` (lowercase, dashes).
2. Register it in [src/content/problems/index.ts](src/content/problems/index.ts).
3. Write the steps. Each step has a `phase`, `title`, `prompt` (the question), optional `hints`, a markdown `answer`, and an optional `diagram` change.
4. Run `npm test`. The validator replays your diagram step by step and tells you exactly which step is wrong.

### Diagram changes

A step's `diagram` changes what is already on screen. The types are in [src/content/types.ts](src/content/types.ts).

| Field | What it does |
|---|---|
| `addNodes` | `{ id, label, kind, x, y, note? }`. `x`/`y` are grid cells. `note` explains why the box is there. |
| `updateNodes` | `{ id, ...changes }`: rename or move a box. |
| `removeNodes` | Box ids to remove. Their arrows are removed too. |
| `addEdges` | `{ from, to, label? }`: an arrow. Its id is `from->to`. |
| `removeEdges` | Arrow ids such as `"app->db"`. |

Changes in a step are applied in this order: remove edges → remove nodes → update nodes → add nodes → add edges. That lets you reroute in one step, for example `app->db` becoming `app->cache`.

Node kinds: `client`, `lb`, `service`, `cache`, `db`, `queue`, `cdn`, `storage`, `external`. Each kind has its own icon and colour.

Tips:
- Keep labels to **16 characters** or fewer (the validator enforces it).
- Keep edge labels short when the boxes are next to each other.
- Up to 5 columns (`x` 0–4) keeps the diagram readable.

## Deploy to GitHub Pages

Pushing to `main` runs [.github/workflows/deploy.yml](.github/workflows/deploy.yml): test, build, publish. Turn it on once in the repo under **Settings → Pages → Source: GitHub Actions**.

## Tech

Vite, React, TypeScript, Motion (animations), react-markdown, Phosphor icons, Vitest.
