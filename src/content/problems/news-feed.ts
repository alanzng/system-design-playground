import type { Problem } from '../types'

export const newsFeed: Problem = {
  id: 'news-feed',
  title: 'Design a News Feed',
  summary: 'A Facebook/Twitter-style home feed: posts from people you follow, ranked and fast. The classic fan-out trade-off.',
  difficulty: 'intermediate',
  tags: ['fan-out', 'caching', 'ranking'],
  steps: [
    {
      phase: 'requirements',
      title: 'Functional requirements',
      prompt: 'What does the news feed need to do? Pin down the scope.',
      hints: ['There are two sides: writing posts and reading the feed.'],
      answer: `**Core**
- A user publishes a post (text, optionally images/video).
- A user sees a **home feed** of posts from people they follow, newest/most relevant first.
- Infinite scroll (pagination).

**Clarify with the interviewer**
- Is the follow graph one-way (Twitter) or two-way friends (Facebook)? Assume **one-way follows**.
- Chronological or **ranked**? Start chronological, add ranking later.

**Out of scope:** likes/comments UI, ads, notifications, search.`,
    },
    {
      phase: 'requirements',
      title: 'Non-functional requirements',
      prompt: 'Which qualities matter most for the feed?',
      answer: `- **Fast feed load:** < 200 ms. It's the app's home screen.
- **Read-heavy:** people scroll far more than they post.
- **Eventual consistency is fine:** a post showing up in followers' feeds a few seconds late is OK.
- **Highly available:** a degraded feed (e.g. slightly stale) is better than no feed.
- **Handle skew:** some users have **millions of followers** (celebrities). The design must not fall over for them.`,
    },
    {
      phase: 'estimation',
      title: 'Traffic',
      prompt: 'Assume 300M daily active users, each opening the feed 10 times a day and posting every other day. Each user follows ~200 accounts. Estimate the load.',
      answer: `| | Per day | Per second |
|---|---|---|
| Feed reads | 300M × 10 = 3B | **~35k/s** (peak ~70k) |
| New posts | 300M × 0.5 = 150M | **~1.7k/s** |
| Feed inserts if fanned out to ~200 followers | 150M × 200 = 30B | **~350k/s** |

Takeaway: reads dominate requests, but **pushing each post into every follower's feed** multiplies writes ~200×. That tension drives the whole design.`,
    },
    {
      phase: 'estimation',
      title: 'Storage and cache',
      prompt: 'How big are the posts table and a precomputed feed cache?',
      answer: `**Posts:** 150M/day × ~1 KB (text + metadata) ≈ **150 GB/day** → ~55 TB/year. Media is stored separately in object storage.

**Feed cache** (only post IDs, not content):
300M users × 500 IDs × 8 bytes ≈ **1.2 TB**, ~2–3 TB with overhead. That's a sharded Redis cluster. Cache only **active users' feeds** to cut it further.

Storing **IDs only** keeps the cache small and means edits/deletes don't require rewriting millions of feeds.`,
    },
    {
      phase: 'api-data',
      title: 'API design',
      prompt: 'Sketch the endpoints for posting and reading the feed.',
      answer: `\`\`\`
POST /api/v1/posts
  body: { text, mediaIds? }
  201 → { postId, createdAt }

GET /api/v1/feed?limit=20&cursor=<opaque>
  200 → { items: [Post…], nextCursor }

POST /api/v1/users/{id}/follow    DELETE … /follow
\`\`\`
- Use **cursor pagination, not offsets**. New posts arriving at the top would shift offsets and cause duplicates/skips (deep dive later).
- The feed returns **hydrated posts** (author name, avatar, media URLs), so the client makes one call.`,
    },
    {
      phase: 'api-data',
      title: 'Data model',
      prompt: 'Which tables do you need, and how is each one accessed?',
      answer: `\`\`\`
posts        post_id (Snowflake, time-sortable) PK, author_id, text, media, created_at
follows      follower_id, followee_id   (index both directions)
feed_cache   user_id → [post_id, …]     (Redis list / sorted set, capped ~500)
\`\`\`
- **posts:** key lookup by ID plus "recent posts by author". Shard by \`author_id\` or \`post_id\`.
- **follows:** "who follows X?" (for fan-out) and "whom does X follow?" (for pull). This is a graph store, or a sharded table indexed both ways.
- **Time-sortable IDs** let you sort and paginate by ID alone.`,
    },
    {
      phase: 'architecture',
      title: 'The write path: posting',
      prompt: 'Start with the easy half. What does it take to publish a post?',
      answer: `Clients talk to stateless services behind a **load balancer**:
1. \`POST /posts\` → **post service** validates the post and assigns a time-sortable \`post_id\`.
2. It writes the post to the **post DB** (sharded by \`post_id\` or \`author_id\`).
3. The author gets **201** right away.

At ~1.7k posts/s this is easy. The hard part is the read side: turning millions of posts into each person's feed.`,
      diagram: {
        addNodes: [
          { id: 'client', label: 'Clients', kind: 'client', x: 0, y: 2, note: 'Mobile and web apps.' },
          { id: 'lb', label: 'Load Balancer', kind: 'lb', x: 1, y: 2 },
          { id: 'posts', label: 'Post Service', kind: 'service', x: 2, y: 1, note: 'Creates and serves posts.' },
          { id: 'postDb', label: 'Post DB', kind: 'db', x: 2, y: 0, note: 'Posts keyed by time-sortable ID.' },
        ],
        addEdges: [
          { from: 'client', to: 'lb' },
          { from: 'lb', to: 'posts', label: 'create post' },
          { from: 'posts', to: 'postDb' },
        ],
      },
    },
    {
      phase: 'architecture',
      title: 'Naive read path: build the feed on read',
      prompt: 'Now the feed. How would you build it when the user opens the app, using only what exists so far?',
      answer: `**Fan-out on read (pull):**
1. The **feed service** asks the **social graph** "whom do I follow?" and gets ~200 IDs.
2. It fetches recent posts from each author through the **post service**.
3. It merges and sorts them, then returns the top 20.

**Problem:** every feed open does ~200 lookups + a merge, at **35k feeds/s → ~7M lookups/s**, and latency suffers. Feeds are read far more often than written, so we should do this work **ahead of time**.`,
      diagram: {
        addNodes: [
          { id: 'feed', label: 'Feed Service', kind: 'service', x: 2, y: 2, note: 'Builds and serves home feeds.' },
          { id: 'graph', label: 'Social Graph', kind: 'db', x: 4, y: 3, note: 'Who follows whom, indexed in both directions.' },
        ],
        addEdges: [
          { from: 'lb', to: 'feed', label: 'get feed' },
          { from: 'feed', to: 'graph', label: 'followees' },
          { from: 'feed', to: 'posts', label: 'fetch posts' },
        ],
      },
    },
    {
      phase: 'architecture',
      title: 'Fan-out on write: precomputed feeds',
      prompt: 'Move the work from read time to write time. What changes?',
      hints: ['Where would a ready-made list of post IDs for each user live?'],
      answer: `**Fan-out on write (push):**
1. On a new post, the post service publishes an event to a **fan-out queue**.
2. **Fan-out workers** look up the author's followers in the social graph and **prepend the post ID** to each follower's list in the **feed cache** (trimmed to ~500).
3. Reading a feed becomes **one cache read** of IDs, then hydration (post content from the post cache/DB).

Feed reads are now O(1) and fast. Writes are amplified (~200 inserts per post), but they're **asynchronous**: the author gets a 201 immediately, and followers see the post seconds later.`,
      diagram: {
        removeEdges: ['feed->graph', 'feed->posts'],
        addNodes: [
          { id: 'queue', label: 'Fan-out Queue', kind: 'queue', x: 3, y: 1, note: 'Buffers new-post events so posting stays fast.' },
          { id: 'fanout', label: 'Fan-out Workers', kind: 'service', x: 4, y: 1, note: 'Push each new post ID into every follower’s feed.' },
          { id: 'feedCache', label: 'Feed Cache', kind: 'cache', x: 3, y: 2, note: 'Redis: user → latest ~500 post IDs.' },
        ],
        addEdges: [
          { from: 'posts', to: 'queue', label: 'new post' },
          { from: 'queue', to: 'fanout' },
          { from: 'fanout', to: 'graph', label: 'followers' },
          { from: 'fanout', to: 'feedCache', label: 'prepend ID' },
          { from: 'feed', to: 'feedCache', label: 'read IDs' },
        ],
      },
    },
    {
      phase: 'deep-dive',
      title: 'The celebrity problem',
      prompt: 'A celebrity with 50M followers posts. What happens with pure fan-out on write, and how do you fix it?',
      hints: ['Not every author needs the same strategy.'],
      answer: `Pure push means **50M cache writes for one post**. That takes minutes, swamps the workers and delays everyone else's posts. Most of those followers won't even open the app today.

**Hybrid approach** ✅
- **Normal users** (< ~10k followers): **push** (fan-out on write).
- **Celebrities:** **don't fan out**. At read time, the feed service fetches recent posts from the few celebrities you follow (cached, hot) and **merges** them with your precomputed feed.

Also skip pushing to **inactive users**, and rebuild their feed on demand when they return.

That's the answer interviewers are looking for: **push for the many, pull for the few.**`,
      diagram: {
        updateNodes: [{ id: 'feed', label: 'Feed Svc (merge)' }],
        addEdges: [{ from: 'feed', to: 'posts', label: 'celebrity posts' }],
      },
    },
    {
      phase: 'deep-dive',
      title: 'Ranking',
      prompt: 'Product wants a ranked feed instead of reverse-chronological. Where does ranking fit?',
      answer: `Two stages, like most production feeds:
1. **Candidate generation:** take the ~500 IDs from the feed cache plus celebrity posts.
2. **Ranking service:** score each candidate with features (affinity with the author, post age, engagement so far, media type) using a model. Return the top N.

Keep it fast:
- Rank only a few hundred candidates, never everything.
- Precompute features (author affinity) offline and cache them.
- Fall back to **chronological** if ranking times out, so the feed is degraded, not down.

Pagination must still be stable: rank a batch once, cache the order for the session and page through it.`,
      diagram: {
        addNodes: [{ id: 'ranking', label: 'Ranking Service', kind: 'service', x: 3, y: 3, note: 'Scores candidate posts; falls back to chronological on timeout.' }],
        addEdges: [{ from: 'feed', to: 'ranking', label: 'score' }],
      },
    },
    {
      phase: 'deep-dive',
      title: 'Images and video',
      prompt: 'Posts often have photos and videos. How do you serve them to millions of scrolling users?',
      answer: `- Clients upload media **directly to object storage** using a pre-signed URL. The post only stores the media ID/URL.
- Async jobs create **thumbnails and multiple resolutions** (and video transcodes, e.g. HLS).
- Feeds return **CDN URLs**. The CDN serves media from edge locations close to users, which is essential at this read volume.
- Clients lazy-load media below the fold and prefetch the next few items.`,
      diagram: {
        addNodes: [
          { id: 'cdn', label: 'CDN', kind: 'cdn', x: 0, y: 3, note: 'Serves images/video from the edge.' },
          { id: 'media', label: 'Media Storage', kind: 'storage', x: 1, y: 3, note: 'Object storage for originals and resized versions.' },
        ],
        addEdges: [
          { from: 'client', to: 'cdn', label: 'media' },
          { from: 'cdn', to: 'media', label: 'origin' },
        ],
      },
    },
    {
      phase: 'deep-dive',
      title: 'Pagination',
      prompt: 'Why is "page 2 = OFFSET 20" wrong for a feed? What do you use instead?',
      answer: `New posts arrive at the top while the user scrolls. With offsets, page 2 shifts down, so the user sees **duplicates** (or misses posts if items are removed).

**Cursor-based pagination:**
- The cursor encodes the **last seen position**, e.g. the last \`post_id\` (time-sortable) or the rank index of a cached ranked list.
- \`GET /feed?cursor=X\` returns items **after** X, which is stable no matter what was inserted above.
- Make the cursor **opaque** (base64) so you can change its contents later.

To pick up new posts, the client separately calls "anything newer than my first item?" and shows a "New posts" pill rather than jumping the list.`,
    },
    {
      phase: 'tradeoffs',
      title: 'Bottlenecks and trade-offs',
      prompt: 'Wrap up: what breaks first, and which trade-offs did you make?',
      answer: `**What breaks first**
- **Fan-out workers during spikes** (big events): the queue backs up. Scale workers on queue lag, and prioritise active users.
- **Feed cache memory:** cache only active users and cap lists at ~500.
- **Hot celebrity posts:** millions of reads of the same post. Replicate them in the cache and serve them from the CDN.

**Trade-offs made**
- **Hybrid push/pull:** fast reads for most users, at the cost of two code paths and a merge step.
- **Eventual consistency:** posts appear seconds later, which keeps posting fast and available.
- **IDs-only feed cache:** small and edit-friendly, but every read needs a hydration step.
- **Ranking with a chronological fallback:** better engagement, plus graceful degradation.
- **Cursor pagination:** stable scrolling, but no "jump to page 7" (which nobody needs in a feed).`,
    },
  ],
}
