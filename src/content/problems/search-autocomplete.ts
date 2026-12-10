import type { Problem } from '../types'

export const searchAutocomplete: Problem = {
  id: 'search-autocomplete',
  title: 'Design Search Autocomplete',
  summary: 'Suggest the top completions as the user types into a search box, in under 100 ms, using popularity from billions of past searches.',
  difficulty: 'intermediate',
  tags: ['trie', 'batch pipeline', 'CDN'],
  steps: [
    {
      phase: 'requirements',
      title: 'Functional requirements',
      prompt: 'What exactly should the search box suggest, and based on what?',
      hints: ['How many suggestions?', 'How are suggestions ranked?', 'How fresh do they need to be?'],
      answer: `**Core**
- As the user types a **prefix**, return the **top 5–10 completions**.
- Ranked by **popularity** (how often people searched for that query), optionally weighted towards recent searches.
- Matching is by **prefix** only ("syst" → "system design", "system of a down").
- Suggestions refresh regularly (e.g. **daily**), with an option for trending queries within the hour.
- Don't suggest **offensive or blocked** terms.

**Out of scope:** spelling correction, personalised suggestions, multiple languages (mention them as extensions).`,
    },
    {
      phase: 'requirements',
      title: 'Non-functional requirements',
      prompt: 'Suggestions appear while the user is typing. What does that imply?',
      answer: `- **Very low latency:** suggestions must keep up with typing, about **< 100 ms** end to end, so the server gets roughly **10–20 ms**.
- **High availability:** if autocomplete fails, search still works, but it should rarely fail.
- **Scalability:** every keystroke can be a request, so request volume is many times the number of searches.
- **Relevance:** the most useful completions first.
- **Freshness:** hours are fine for most queries; trending events benefit from minutes.`,
    },
    {
      phase: 'estimation',
      title: 'Traffic and data size',
      prompt: 'Assume 10M daily users, each doing 10 searches. How many autocomplete requests per second, and how much data to index?',
      answer: `**Requests:** with client-side **debouncing** (send after ~150 ms of no typing), a search triggers about **4** requests instead of one per character.
10M × 10 × 4 = **400M requests/day** → 400M / 86.4k ≈ **~4.6k/s**, **~10k/s peak**.

**Data:** say **100M distinct queries** seen per month. Drop the long tail (queries searched only once or twice) → keep ~**10M** useful queries.
A trie over 10M queries (~20 chars each) with the top suggestions stored at each node is roughly **tens of GB**, so it fits in the memory of a few large servers.

**Logs:** 100M searches/day × ~100 B ≈ **10 GB/day** of raw search logs feeding the counts.`,
    },
    {
      phase: 'api-data',
      title: 'API design',
      prompt: 'What does the autocomplete endpoint look like, and what can the client do to help?',
      answer: `\`\`\`
GET /v1/autocomplete?q=system%20de&limit=5
→ 200 { "suggestions": ["system design", "system design interview", …] }
\`\`\`

**Client-side help (big win):**
- **Debounce** keystrokes (~100–200 ms), so fast typists don't send a request per letter.
- **Cancel** in-flight requests when a newer prefix is typed, and ignore out-of-order responses.
- **Cache responses** in the browser: going back to "sys" after deleting characters costs nothing.
- **Normalise** before sending: lowercase, trim whitespace.

Responses are tiny and **cacheable** (\`Cache-Control: max-age=…\`) because the same prefixes are requested over and over.`,
    },
    {
      phase: 'api-data',
      title: 'Data model: the trie',
      prompt: 'Which data structure answers "top 5 completions for this prefix" fast?',
      hints: ['A tree where each edge is a character.', 'What if every node already knew its best completions?'],
      answer: `A **trie (prefix tree)**: each node is a prefix, and children extend it by one character. "sys" → "syst" → "syste" …

**Naive lookup:** walk to the prefix node (O(p) for prefix length p), then search the **whole subtree** for the most frequent queries. That's too slow for short prefixes like "s", whose subtree is huge.

**Optimised:** store the **top k completions at every node**:
\`\`\`
node "syst" → top5: [("system design", 9.1M), ("system of a down", 4.2M), …]
\`\`\`
A lookup is now **O(p)**: walk to the node and return its list. Cap the prefix length (e.g. 50 chars).

The cost is **memory** (k entries per node) and **slower updates** (a count change must update top-k lists up the path), which is why the trie is **rebuilt offline**, not updated per search.`,
    },
    {
      phase: 'architecture',
      title: 'Naive: query the database',
      prompt: 'Start simple: how would you answer autocomplete straight from a table of query counts?',
      answer: `Keep a table \`(query, count)\` and run:
\`\`\`sql
SELECT query FROM query_counts
WHERE query LIKE 'syst%'
ORDER BY count DESC LIMIT 5;
\`\`\`
With an index on \`query\` this works for a small product, but at 10k requests/s:
- short prefixes ("s") match **millions of rows** that must be sorted every time;
- every keystroke hits the database.

It's too slow and too expensive. We need a structure that is **precomputed and in memory**.`,
      diagram: {
        addNodes: [
          { id: 'client', label: 'Search Box', kind: 'client', x: 0, y: 1, note: 'Browser/app; debounces keystrokes.' },
          { id: 'api', label: 'Autocomplete API', kind: 'service', x: 1, y: 1, note: 'Stateless service answering prefix queries.' },
          { id: 'store', label: 'Query Counts DB', kind: 'db', x: 2, y: 1, note: 'Table of (query, count), queried with LIKE prefix%.' },
        ],
        addEdges: [
          { from: 'client', to: 'api', label: 'prefix' },
          { from: 'api', to: 'store', label: 'LIKE + sort' },
        ],
      },
    },
    {
      phase: 'architecture',
      title: 'Serve from an in-memory trie',
      prompt: 'Replace the database on the hot path. What serves the requests now?',
      answer: `**Trie servers** hold the whole trie (with top-k per node) **in memory**. A request is a walk down p characters plus returning a precomputed list: **microseconds**.

- The trie is **read-only** while serving. No locks, and easy to replicate: run many identical copies behind the API for throughput and availability.
- The API service can be merged into the trie servers, or kept separate for things like filtering and logging.

Now the question is: **who builds the trie, and how often?**`,
      diagram: {
        updateNodes: [{ id: 'store', label: 'Trie Servers', kind: 'cache', note: 'Hold the trie with top-k at each node, in memory; read-only replicas.' }],
        removeEdges: ['api->store'],
        addEdges: [{ from: 'api', to: 'store', label: 'walk' }],
      },
    },
    {
      phase: 'architecture',
      title: 'Offline pipeline to build the trie',
      prompt: 'Popularity comes from what people search for. How do search logs become a fresh trie on the servers?',
      answer: `A batch pipeline, run e.g. **daily**:
1. Every search is written to **search logs** (append-only, in object storage or Kafka).
2. An **aggregator** (Spark/MapReduce) counts searches per normalised query, often weighting recent days more, and drops rare queries.
3. A **trie builder** builds the trie with top-k per node, then writes an immutable **trie snapshot**.
4. Trie servers **load the new snapshot** and swap it in atomically (build in the background, switch a pointer), so there's no downtime.

Serving and building are fully separated: a slow or failed build just means yesterday's suggestions keep serving.`,
      diagram: {
        addNodes: [
          { id: 'logs', label: 'Search Logs', kind: 'storage', x: 0, y: 3, note: 'Every executed search, appended continuously.' },
          { id: 'aggregator', label: 'Log Aggregator', kind: 'service', x: 2, y: 3, note: 'Batch job counting searches per query.' },
          { id: 'builder', label: 'Trie Builder', kind: 'service', x: 3, y: 3, note: 'Builds the trie with top-k at each node.' },
          { id: 'snapshots', label: 'Trie Snapshots', kind: 'storage', x: 3, y: 2, note: 'Versioned, immutable trie files.' },
        ],
        addEdges: [
          { from: 'client', to: 'logs', label: 'searches' },
          { from: 'logs', to: 'aggregator' },
          { from: 'aggregator', to: 'builder', label: 'counts' },
          { from: 'builder', to: 'snapshots' },
          { from: 'snapshots', to: 'store', label: 'load' },
        ],
      },
    },
    {
      phase: 'deep-dive',
      title: 'Sharding the trie',
      prompt: 'The trie grows beyond one machine’s memory. How do you split it?',
      hints: ['Are queries starting with "s" as common as those starting with "x"?'],
      answer: `**Shard by prefix:** e.g. shard 1 = a–f, shard 2 = g–m … The API routes by the first character(s).

**But letters are skewed:** far more queries start with "s" or "c" than "x" or "q". Equal ranges give uneven shards.
- Split ranges using the **actual distribution** from the aggregator: "s" may get its own shards (sa–sh, si–sz), while "u–z" share one.
- Keep a small **shard map** (prefix range → shard) that the API loads with each snapshot.

**Replicate each shard** several times for read throughput and availability. Since the trie is read-only, replicas never need to coordinate.

Alternative: shard by a hash of the full query, then **scatter-gather** each request across shards and merge the top-k. It's simpler to balance, but every request touches every shard, which is worse for latency.`,
      diagram: {
        updateNodes: [{ id: 'store', label: 'Trie Shards', note: 'Prefix-range shards, sized by real query distribution; replicated.' }],
      },
    },
    {
      phase: 'deep-dive',
      title: 'Caching popular prefixes',
      prompt: 'A small number of prefixes ("a", "th", "how to") get a big share of requests. How do you avoid recomputing them?',
      answer: `The answers for short, popular prefixes are **the same for everyone** and change at most once a day, so they cache perfectly:

- **Browser cache:** repeated prefixes in one session are free.
- **CDN / edge cache** with \`Cache-Control: max-age=3600\`: most requests for popular prefixes never reach your servers, and are served from a location near the user (lower latency too).
- An in-memory cache in the API for the top few thousand prefixes.

Invalidate by **versioning**: include the snapshot version in the cache key, or simply let a TTL expire after each daily build.`,
      diagram: {
        addNodes: [{ id: 'cdn', label: 'CDN Edge Cache', kind: 'cdn', x: 1, y: 0, note: 'Caches responses for popular prefixes close to users.' }],
        addEdges: [
          { from: 'client', to: 'cdn', label: 'popular' },
          { from: 'cdn', to: 'api', label: 'miss' },
        ],
      },
    },
    {
      phase: 'deep-dive',
      title: 'Trending queries',
      prompt: 'A big news event happens. The daily trie won’t know about it until tomorrow. How do you surface trending queries within minutes?',
      answer: `Add a **real-time path** next to the daily batch:
- Stream search events (Kafka) into a **trending service** (Flink/streaming job) that counts queries over a **sliding window** (e.g. the last hour) and detects sudden spikes against their usual rate.
- It keeps a small, frequently updated top list per prefix, for **trending queries only**.
- At serve time, the API **merges** the trie's top-k with trending results, boosting spiking queries.

The daily trie stays simple and stable; the streaming layer handles the small, fast-changing part. That's the **lambda architecture** pattern (batch + speed layer).`,
      diagram: {
        addNodes: [{ id: 'trending', label: 'Trending Svc', kind: 'service', x: 1, y: 2, note: 'Streaming counts over the last hour; merged into results.' }],
        addEdges: [
          { from: 'logs', to: 'trending', label: 'stream' },
          { from: 'api', to: 'trending', label: 'merge' },
        ],
      },
    },
    {
      phase: 'deep-dive',
      title: 'Filtering bad suggestions',
      prompt: 'Popularity alone can surface offensive, dangerous or legally problematic suggestions. Where do you filter them?',
      answer: `Filter in **two places**:
1. **At build time:** the aggregator drops queries matching a blocklist and a classifier (hate, adult, violence, personal data). Most bad suggestions never enter the trie.
2. **At serve time:** the API checks results against a small, **instantly updatable blocklist**. That handles urgent removals (a legal takedown, a breaking-news tragedy) without waiting for tomorrow's build.

Also guard against **manipulation**: bots searching a phrase millions of times to push it into suggestions. Count unique users rather than raw searches, and rate-limit or drop bot traffic before aggregation.`,
    },
    {
      phase: 'tradeoffs',
      title: 'Bottlenecks and trade-offs',
      prompt: 'Wrap up: what are the limits, and which trade-offs did you make?',
      answer: `**Limits**
- **Memory:** top-k at every node multiplies trie size. Prune rare queries and cap the prefix length.
- **Build time:** a full daily rebuild grows with data. Build incrementally or per shard.
- **Freshness:** batch-only suggestions lag events by up to a day, which the trending path covers.

**Trade-offs made**
- **Precomputed top-k per node:** O(prefix) lookups, but more memory and offline rebuilds instead of live updates.
- **Offline batch + streaming trending:** stable and simple core, plus a small fast layer, at the cost of two pipelines and a merge.
- **Prefix-range sharding:** each request hits one shard, but ranges need rebalancing as the distribution changes.
- **Aggressive caching (browser + CDN):** most traffic never reaches servers, but suggestions can be up to a TTL stale.

**Extensions:** personalisation (blend in the user's own history), multiple languages (one trie per locale), fuzzy matching for typos.`,
    },
  ],
}
