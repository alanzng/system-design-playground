import type { Problem } from '../types'

export const twitterSearch: Problem = {
  id: 'twitter-search',
  title: 'Design Twitter Search',
  summary: 'Make every new tweet searchable within seconds and answer keyword queries over billions of tweets in milliseconds: inverted indexes, sharding, scatter-gather and ranking.',
  difficulty: 'intermediate',
  tags: ['inverted index', 'scatter-gather', 'real-time'],
  steps: [
    {
      phase: 'requirements',
      title: 'Functional requirements',
      prompt: 'What should search do? What will you leave out?',
      answer: `**Core**
- Search tweets by **keywords** and **hashtags**.
- New tweets become searchable **within seconds** (people search for breaking news).
- Results are **ranked**, mixing recency and engagement, with a "Latest" mode sorted by time.
- Simple filters: \`from:user\`, date range, has media.

**Out of scope:** people search, query autocomplete (its own problem), ads, personalised ranking models in depth.`,
    },
    {
      phase: 'requirements',
      title: 'Non-functional requirements',
      prompt: 'What matters most for a real-time search system?',
      answer: `- **Freshness:** a tweet is searchable **< 10 s** after posting.
- **Low latency:** results in **< 200 ms** at p99.
- **High write rate:** every tweet is indexed, including spikes during big events.
- **Scale:** billions of tweets, growing every day.
- **Available over consistent:** returning results that miss a tweet or two for a few seconds is fine. Being down is not.
- **Deleted tweets disappear** quickly (a legal and trust requirement).`,
    },
    {
      phase: 'estimation',
      title: 'Writes, queries and index size',
      prompt: 'Assume 500M tweets/day with ~20 searchable terms each, and 300M searches/day. Estimate the load and how big the index gets.',
      answer: `**Writes**
- 500M / 86,400 ≈ **~6k tweets/s**, ~**20k/s** in spikes.
- × 20 terms ≈ **120k posting-list appends/s**, up to ~400k/s.

**Queries**
- 300M / 86,400 ≈ **~3.5k searches/s**, ~**10k/s** at peak.

**Index size**
- A posting is roughly a tweet ID (8 bytes, compressible). 20 per tweet ≈ ~160 bytes → **~80 GB of postings per day**.
- The last **7 days** ≈ **~560 GB**: small enough to keep **in RAM** across a few dozen machines.
- Years of history reach **tens of TB**: keep that on SSD.

Takeaway: recent tweets get most of the queries. Keep them **in memory**; older ones can be slower.`,
    },
    {
      phase: 'api-data',
      title: 'API',
      prompt: 'Sketch the search endpoint.',
      answer: `\`\`\`
GET /search?q=world+cup&mode=top|latest&cursor=...&limit=20
→ {
    tweets: [ { id, author, text, createdAt, likes, ... } ],
    nextCursor
  }
\`\`\`
- \`q\` supports terms, \`#hashtags\`, \`"exact phrases"\`, and filters like \`from:fifa\`.
- **Cursor** pagination. For "latest", the cursor is the last tweet ID seen, so the next page means "older than this ID". Offsets would shift as new tweets arrive.
- The index returns **tweet IDs**. The service then fetches (hydrates) the full tweets.`,
    },
    {
      phase: 'api-data',
      title: 'Inverted index',
      prompt: 'How do you find every tweet containing "world" and "cup" without scanning billions of tweets?',
      hints: ['Think of the index at the back of a book.'],
      answer: `An **inverted index** maps each **term** to a **posting list**: the IDs of the tweets that contain it.

\`\`\`
"world"   → [9876, 9871, 9840, 9811, ...]
"cup"     → [9876, 9840, 9799, ...]
"#wc2026" → [9876, 9802, ...]
\`\`\`
- Tweet text is **tokenised**: lower-cased, split into words, hashtags and mentions kept as terms.
- Tweet IDs are **time-sortable** (Snowflake), so posting lists are kept **newest first**. "Latest" results come straight off the front of the list.
- **AND query:** walk both lists together and keep the IDs present in both. That's fast because both are sorted.

The full tweet (text, author, counts) lives in the **tweet store**, not in the index.`,
    },
    {
      phase: 'architecture',
      title: 'Index tweets as they are posted',
      prompt: 'Draw the simplest design: tweets flow into an index, and searches read from it.',
      answer: `**Write path**
1. The tweet service publishes every new tweet to a **tweet stream** (Kafka).
2. **Indexers** consume the stream, tokenise each tweet, and append its ID to the posting lists in the **inverted index**.

**Read path**
3. The **search service** parses the query, looks up the posting lists, intersects them, and returns the top IDs.

The stream decouples posting from indexing. A burst of tweets queues up instead of slowing down posting, and indexers can replay the stream to rebuild an index.`,
      diagram: {
        addNodes: [
          { id: 'client', label: 'Clients', kind: 'client', x: 0, y: 1, note: 'Apps posting tweets and running searches.' },
          { id: 'tweets', label: 'Tweet Service', kind: 'service', x: 1, y: 0, note: 'Saves new tweets and publishes them.' },
          { id: 'stream', label: 'Tweet Stream', kind: 'queue', x: 3, y: 0, note: 'Kafka topic of new, edited and deleted tweets.' },
          { id: 'indexers', label: 'Indexers', kind: 'service', x: 3, y: 2, note: 'Tokenise tweets and append IDs to posting lists.' },
          { id: 'shard2', label: 'Inverted Index', kind: 'db', x: 2, y: 2, note: 'Term → posting list of tweet IDs, newest first.' },
          { id: 'search', label: 'Search Service', kind: 'service', x: 1, y: 2, note: 'Parses queries, reads posting lists, merges results.' },
        ],
        addEdges: [
          { from: 'client', to: 'tweets', label: 'post' },
          { from: 'tweets', to: 'stream' },
          { from: 'stream', to: 'indexers' },
          { from: 'indexers', to: 'shard2' },
          { from: 'client', to: 'search', label: 'search' },
          { from: 'search', to: 'shard2', label: 'lookup' },
        ],
      },
    },
    {
      phase: 'architecture',
      title: 'Shard the index: scatter-gather',
      prompt: 'One machine cannot hold or serve the whole index. How do you split it, and how does a query run?',
      hints: ['You can split by term, or by tweet. What does each mean for a query with two words?'],
      answer: `**Two ways to split**
- **By term** ("world" on shard 1, "cup" on shard 2): a two-word query must ship posting lists between shards to intersect them, and a trending term makes one shard hot.
- **By document (tweet)** ✅: each shard indexes a slice of the tweets, with its own complete small index. Any query can be answered **fully within each shard**.

**Scatter-gather**
1. The search service sends the query to **every shard** in parallel.
2. Each shard returns its local **top k**.
3. The service **merges** them into the global top k.

Query latency is set by the **slowest shard**, so keep shards evenly loaded and set a timeout: answer with what arrived in time.`,
      diagram: {
        updateNodes: [{ id: 'shard2', label: 'Index Shard 2', note: 'A slice of tweets with its own complete index.' }],
        addNodes: [
          { id: 'shard1', label: 'Index Shard 1', kind: 'db', x: 2, y: 1, note: 'Another slice of tweets.' },
          { id: 'shard3', label: 'Index Shard 3', kind: 'db', x: 2, y: 3, note: '… and so on, dozens of shards.' },
        ],
        addEdges: [
          { from: 'indexers', to: 'shard1' },
          { from: 'indexers', to: 'shard3' },
          { from: 'search', to: 'shard1' },
          { from: 'search', to: 'shard3' },
        ],
      },
    },
    {
      phase: 'architecture',
      title: 'Hydrate the results',
      prompt: 'The shards return tweet IDs. What happens before the user sees results?',
      answer: `**Hydration:** the search service batch-fetches the full tweets for the winning IDs from the **tweet store** (behind a cache): text, author, media, like and retweet counts.

Along the way it:
- **Drops** tweets that were deleted, or from accounts that are suspended, protected or blocked by the viewer. The index may lag behind these changes, so check at read time.
- Applies the final **ranking** using fresh engagement counts.
- Builds the cursor for the next page.

Fetching only the top ~20 tweets keeps this cheap. The index never needs to hold the full text.`,
      diagram: {
        addNodes: [{ id: 'store', label: 'Tweet Store', kind: 'db', x: 0, y: 3, note: 'Full tweets by ID (cached); written by the Tweet Service.' }],
        addEdges: [{ from: 'search', to: 'store', label: 'hydrate' }],
      },
    },
    {
      phase: 'deep-dive',
      title: 'A real-time in-memory index',
      prompt: 'Indexing must keep up with 20k tweets/s while queries read the same index. How is the index stored in memory?',
      answer: `- Tweet IDs only ever **increase**, so indexing is **append-only**: add the new ID to the front of each term's posting list. Nothing in the middle is rewritten.
- Posting lists are stored in **blocks**, compressed with delta encoding (store differences between IDs, which are small numbers).
- **One writer per shard, many readers:** the writer publishes a "max visible ID" after each append, and readers only look up to that. No locks on the read path.
- Each shard fills a **segment** (e.g. a few hours of tweets), then freezes it and starts a new one. Frozen segments are compacted and can be shipped to the archive.
- **Deletes:** keep a deleted-IDs set that every query filters against. Postings are dropped later, during compaction.`,
    },
    {
      phase: 'deep-dive',
      title: 'Ranking',
      prompt: '"world cup" matches 50 million tweets. How do you pick the best 20 within 200 ms?',
      answer: `**Two phases:**
1. **Candidate retrieval** (on each shard, cheap): walk the posting lists newest first and score each match with a light formula: text match, recency, author quality, engagement so far. Stop early once you have enough good candidates (e.g. the newest few thousand matches).
2. **Re-ranking** (in the search service, expensive): merge candidates from all shards and score the top few hundred with a richer model that includes fresh engagement and the viewer's network.

**"Latest" mode** skips most of this: the first IDs off the posting lists *are* the answer.

**Signals that change fast** (likes, retweets) are read from a separate counter store at query time, so the index doesn't have to be updated on every like.`,
    },
    {
      phase: 'deep-dive',
      title: 'Older tweets: tiers',
      prompt: 'RAM holds about a week of tweets. How do you search years of history without paying for petabytes of RAM?',
      answer: `Split the index by **time** into tiers:
- **Real-time tier:** the last ~7 days, in memory, built from the stream. It serves most queries.
- **Archive tier:** everything older, on **SSD**, built in **batch** from the tweet store (offline jobs, heavy compression, a different shard layout).

The search service queries the real-time tier first. It goes to the archive only if the query asks for older dates, or the recent tier didn't return enough results.

Archive queries are slower and rarer, so they can run on fewer, cheaper machines.`,
      diagram: {
        addNodes: [{ id: 'archive', label: 'Archive Index', kind: 'storage', x: 1, y: 4, note: 'Older tweets on SSD, rebuilt in batch from the tweet store.' }],
        addEdges: [
          { from: 'store', to: 'archive', label: 'batch build' },
          { from: 'search', to: 'archive', label: 'older' },
        ],
      },
    },
    {
      phase: 'deep-dive',
      title: 'Spikes and hot queries',
      prompt: 'A goal is scored in the World Cup final. Millions search for the same thing and tweets about it pour in. What do you do?',
      answer: `**Reads**
- **Cache results** for popular queries for a few seconds. "world cup" might get 50k searches/s, but needs computing only once per few seconds. Seconds-old results are fine.
- **Coalesce** identical in-flight queries, so a cache miss triggers one computation, not thousands.

**Writes**
- The stream absorbs the burst. Indexers may lag a few seconds; that's acceptable.
- Add **replicas** of each shard to spread query load (every replica indexes the same stream).

**Graceful degradation:** under extreme load, shorten the candidate scan, skip the expensive re-ranking, or serve from the cache only.`,
      diagram: {
        addNodes: [{ id: 'qcache', label: 'Query Cache', kind: 'cache', x: 0, y: 2, note: 'Results of hot queries for a few seconds.' }],
        addEdges: [{ from: 'search', to: 'qcache', label: 'hot' }],
      },
    },
    {
      phase: 'deep-dive',
      title: 'Replicas and failures',
      prompt: 'With dozens of shards, some machine is always down. How does search stay available?',
      answer: `- **Replicate every shard** (e.g. 3 replicas). Each replica consumes the same tweet stream, so they converge on the same index independently.
- The search service sends each shard's part of the query to **one healthy replica**, and can retry or "hedge" (send to a second replica if the first is slow).
- **Partial results:** if a shard can't answer in time, return results without it. Missing a slice of tweets is better than an error.
- **Recovery:** a new or restarted replica loads the latest **snapshot** of its index, then replays the stream from the snapshot's offset to catch up.`,
    },
    {
      phase: 'deep-dive',
      title: 'Why not just use Elasticsearch?',
      prompt: 'Elasticsearch already does full-text search with shards and replicas. Would you use it here? Where would it struggle at this scale?',
      hints: ['How does Elasticsearch make a new document searchable, and what does it do with the pieces afterwards?'],
      answer: `**Often, yes.** Elasticsearch (or OpenSearch) *is* this design: an inverted index (Lucene) per shard, documents split across shards, replicas, and scatter-gather queries. For most companies, "use Elasticsearch" is the right answer. Interviewers then ask how it works and where it breaks.

**Where a general-purpose engine strains at Twitter's scale**
- **Freshness under heavy writes:** new documents become searchable on a **refresh** (about every second), which writes a small **segment**. Small segments are then constantly **merged** in the background. At 20k tweets/s in spikes, merging eats CPU and disk I/O. Tweet IDs only increase, so a custom index can simply append to the front of each posting list and never merge to keep time order.
- **Updates are reindexes:** changing a like count means deleting and re-adding the whole document. That's why fast-changing signals live in a separate counter store.
- **Paying for unused features:** stored JSON source, flexible mappings and general relevance scoring cost memory and CPU. Tweets are tiny, immutable and mostly searched by recency.
- **Tail latency and cost:** with hundreds of shards per query, the slowest shard sets latency. At this size, tight control over memory layout and request handling is worth owning.

This is why Twitter built its real-time search, **Earlybird**, on **Lucene** (the library) instead of running a stock engine.

**A sensible split**
- **Real-time tier:** custom, in-memory, append-only, built for recency.
- **Archive tier**, or a smaller product's search: Elasticsearch/OpenSearch is a fine choice. Writes are batched, freshness matters less, and operating it is well understood.

**In the interview:** start with Elasticsearch, explain what's inside it, then say what you'd change at extreme scale and why.`,
    },
    {
      phase: 'tradeoffs',
      title: 'Bottlenecks and trade-offs',
      prompt: 'Wrap up: what are the bottlenecks, and which trade-offs did you make?',
      answer: `**Bottlenecks**
- **Fan-out:** every query hits every shard, so the slowest shard sets latency. Even shards, hedged requests and timeouts help.
- **Memory:** the real-time tier must fit in RAM. Time tiers keep it to about a week.
- **Spikes** in both tweets and queries. The stream, query cache and replicas absorb them.

**Trade-offs made**
- **Custom real-time index instead of stock Elasticsearch:** faster indexing and recency queries, but you build and operate it yourself.
- **Partition by document**, not term: every shard does work for every query, but there's no cross-shard intersection and no hot term shard.
- **Append-only, time-ordered index:** very fast indexing and "latest" queries, but deletes and edits need a filter until compaction.
- **Seconds of lag and partial results:** fresh and available rather than perfectly complete.
- **Two-phase ranking:** good results within the time budget, at the cost of only re-ranking a candidate subset.`,
    },
  ],
}
