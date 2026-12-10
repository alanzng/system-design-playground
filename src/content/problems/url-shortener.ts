import type { Problem } from '../types'

export const urlShortener: Problem = {
  id: 'url-shortener',
  title: 'Design a URL Shortener',
  summary: 'Turn long links into short ones (like bit.ly) and redirect billions of clicks fast. The classic read-heavy warm-up.',
  difficulty: 'beginner',
  tags: ['caching', 'key generation', 'read-heavy'],
  steps: [
    {
      phase: 'requirements',
      title: 'Functional requirements',
      prompt: 'What must the service actually do? List the core features before anything else.',
      hints: ['Think about the two main user actions.', 'What optional features do interviewers often ask about?'],
      answer: `**Core**
- Given a long URL, return a short unique URL (e.g. \`sho.rt/aZ3kP9q\`).
- Visiting the short URL redirects to the original.

**Nice to have** (confirm with the interviewer)
- Custom aliases (\`sho.rt/my-launch\`).
- Expiry time per link.
- Click analytics (count, referrer, country).

**Out of scope:** user accounts, editing a link's destination, link previews.`,
    },
    {
      phase: 'requirements',
      title: 'Non-functional requirements',
      prompt: 'Which qualities matter most here: latency, availability, consistency? What is the read:write ratio?',
      hints: ['How often is a link clicked compared to how often it is created?'],
      answer: `- **Read-heavy:** roughly **100 reads : 1 write**. Optimise the redirect path.
- **Low latency:** redirects should take < 50 ms server-side, because users feel it.
- **Highly available:** a broken redirect breaks someone else's website. Prefer availability over strict consistency.
- **Short codes must be unique** and not guessable in sequence (no enumerating everyone's links).
- **Durable:** a link created should work for years.`,
    },
    {
      phase: 'estimation',
      title: 'Traffic',
      prompt: 'Assume 100M new URLs per day. Estimate writes/sec and reads/sec.',
      answer: `Assumptions: **100M writes/day**, read:write = **100:1**, **86,400 s/day** (round to ~100k for quick mental maths).

| | Per day | Per second | Peak (×2) |
|---|---|---|---|
| Writes | 100M | 100M / 86.4k ≈ **1.2k/s** | ~2.4k/s |
| Reads | 10B | 10B / 86.4k ≈ **116k/s** | ~230k/s |

Takeaway: writes are easy, but **reads need caching and horizontal scale**.`,
    },
    {
      phase: 'estimation',
      title: 'Storage and key length',
      prompt: 'How much storage over 5 years? How many characters does the short code need?',
      hints: ['Use base62: a-z, A-Z, 0-9.'],
      answer: `**Storage:** 100M/day × 365 × 5 ≈ **180B URLs**. At ~500 bytes per row: 180B × 500 B ≈ **90 TB**. That's too much for one machine, so plan for **sharding**.

**Key length (base62):**
- 62⁶ ≈ 57 billion. Not enough for 180B.
- 62⁷ ≈ **3.5 trillion**, which is about 20× headroom. ✅ **7 characters.**

**Cache size (80/20 rule):** the textbook upper bound caches 20% of daily requests: 10B × 20% × 500 B ≈ **1 TB**. Many of those requests repeat the same links, so the real hot set is smaller. If you *assume* ~1B distinct links are read per day, 20% of them is ~**100 GB**. Either fits a sharded Redis cluster, so state your assumption.

**Bandwidth:** 116k reads/s × 500 B ≈ **58 MB/s** out.`,
    },
    {
      phase: 'api-data',
      title: 'API design',
      prompt: 'Sketch the endpoints. What does each take and return?',
      answer: `\`\`\`
POST /api/v1/urls
  body: { longUrl, customAlias?, expiresAt? }
  201 → { shortUrl, code, expiresAt }
  409 if customAlias is taken

GET /{code}
  301/302 → Location: <longUrl>
  404 if unknown, 410 if expired
\`\`\`

- Rate-limit \`POST\` by API key / IP to stop spam.
- \`GET /{code}\` is the hot path. Keep it tiny: one lookup, one redirect.`,
    },
    {
      phase: 'api-data',
      title: 'Data model',
      prompt: 'What does a stored row look like, and what is the access pattern?',
      answer: `\`\`\`
urls
  code        string  (PK, 7 chars)
  long_url    string
  created_at  timestamp
  expires_at  timestamp?
  owner_id    string?
\`\`\`

The access pattern is a **single key lookup by code**, with no joins and no range scans. That points to a **key-value / wide-column store** (DynamoDB, Cassandra), which shards naturally by \`code\`. A relational DB works early on, but you'd shard it manually later.`,
    },
    {
      phase: 'architecture',
      title: 'Simplest thing that works',
      prompt: 'Draw the minimum design that handles create and redirect.',
      answer: `One app server and one database:

1. \`POST\`: generate a code, insert \`(code, long_url)\`, return the short URL.
2. \`GET /{code}\`: look up the code and return a redirect.

It works, but has a **single point of failure** and can't handle ~116k reads/s. Next we scale it.`,
      diagram: {
        addNodes: [
          { id: 'client', label: 'Client', kind: 'client', x: 0, y: 1, note: 'Browser following a short link, or an app creating one.' },
          { id: 'app', label: 'App Server', kind: 'service', x: 2, y: 1, note: 'Creates codes and serves redirects.' },
          { id: 'db', label: 'Database', kind: 'db', x: 4, y: 1, note: 'Stores code → long URL.' },
        ],
        addEdges: [
          { from: 'client', to: 'app' },
          { from: 'app', to: 'db', label: 'read/write' },
        ],
      },
    },
    {
      phase: 'architecture',
      title: 'Scale the app tier',
      prompt: 'One server cannot take 116k req/s and is a single point of failure. What changes?',
      answer: `Make app servers **stateless** and run many behind a **load balancer**:
- Add servers to add capacity, and lose one without an outage.
- The LB does health checks and spreads load (round robin / least connections).
- Run LBs as an active-passive pair (or use a managed LB) so the LB itself isn't a single point of failure.`,
      diagram: {
        removeEdges: ['client->app'],
        updateNodes: [{ id: 'app', label: 'App Servers' }],
        addNodes: [{ id: 'lb', label: 'Load Balancer', kind: 'lb', x: 1, y: 1, note: 'Spreads traffic across stateless app servers and drops unhealthy ones.' }],
        addEdges: [
          { from: 'client', to: 'lb' },
          { from: 'lb', to: 'app' },
        ],
      },
    },
    {
      phase: 'architecture',
      title: 'Speed up reads with a cache',
      prompt: 'Reads are 100× writes and a small set of links gets most clicks. How do you protect the database?',
      hints: ['Which caching pattern fits a lookup that rarely changes?'],
      answer: `Put a **cache-aside** layer (Redis/Memcached) in front of the DB:

1. On a redirect, read the cache first.
2. On a miss, read the DB and populate the cache with a TTL.
3. On create, write to the DB. Caching on first read is fine, because new links are rarely hot immediately.

Mappings almost never change, so **invalidation is easy**. Evict with **LRU** and size the cache for the ~100 GB hot set. Expect a 90%+ hit rate, which takes the DB from 116k reads/s down to ~10k.`,
      diagram: {
        removeEdges: ['app->db'],
        addNodes: [{ id: 'cache', label: 'Redis Cache', kind: 'cache', x: 3, y: 0, note: 'Holds hot code → URL mappings; absorbs most of the read traffic.' }],
        addEdges: [
          { from: 'app', to: 'cache', label: 'get' },
          { from: 'app', to: 'db', label: 'miss / write' },
        ],
      },
    },
    {
      phase: 'deep-dive',
      title: 'Generating unique short codes',
      prompt: 'How do you generate a 7-char code that is unique across many app servers? Compare at least two approaches.',
      hints: ['What happens if two servers hash the same URL at once?', 'Could codes be prepared ahead of time?'],
      answer: `| Approach | How | Problems |
|---|---|---|
| **Hash + truncate** | MD5(longUrl) → first 7 base62 chars | Collisions: you must check the DB and retry. The same URL always gives the same code. |
| **Global counter** | Auto-increment ID → base62 | The counter is a bottleneck and single point of failure. Codes are guessable in sequence. |
| **Key Generation Service** ✅ | Pre-generate random unique codes offline. Each app server takes a **batch** (e.g. 1,000) into memory. | A server crash wastes its unused batch, which is fine with 3.5T codes. |

**Pick the KGS:** no collision checks on the hot path, no per-request coordination, and the codes aren't guessable.

**Custom aliases:** a user could pick an alias that the KGS later hands out. Prevent it by giving aliases their own namespace (e.g. a different length, or allowing \`-\` only in aliases), or by marking a chosen alias as used in the KGS pool. Either way, generated-code inserts stay conditional (put-if-not-exists) as a safety net. On the very rare conflict, take the next key. Run the KGS with a replica. App servers keep a local batch, so a short KGS outage doesn't block creates.`,
      diagram: {
        addNodes: [{ id: 'kgs', label: 'Key Gen Service', kind: 'service', x: 2, y: 2, note: 'Hands out batches of pre-generated unique codes, so app servers never collide.' }],
        addEdges: [{ from: 'app', to: 'kgs', label: 'fetch batch' }],
      },
    },
    {
      phase: 'deep-dive',
      title: '301 vs 302, and analytics',
      prompt: 'Should the redirect be 301 or 302? How do you record clicks without slowing redirects?',
      answer: `- **301 (permanent):** browsers cache it, so repeat clicks skip your servers. That means less load, **but you can't count those clicks**.
- **302 (temporary):** every click hits you, so analytics are accurate.
- **Pick 302 if analytics matter** (they usually do for a product like bit.ly). Otherwise 301.

**Analytics without hurting latency:** the app publishes a click event (code, timestamp, referrer, country) to a **queue** (Kafka) and redirects immediately. **Consumers** aggregate the events into an analytics store asynchronously. If the queue is slow, redirects are unaffected.`,
      diagram: {
        addNodes: [
          { id: 'queue', label: 'Click Events', kind: 'queue', x: 3, y: 2, note: 'Kafka topic; decouples click tracking from the redirect path.' },
          { id: 'analytics', label: 'Analytics Jobs', kind: 'service', x: 4, y: 2, note: 'Consume click events and aggregate counts.' },
          { id: 'analyticsDb', label: 'Analytics DB', kind: 'db', x: 4, y: 3, note: 'Column store for aggregated click stats.' },
        ],
        addEdges: [
          { from: 'app', to: 'queue', label: 'click event' },
          { from: 'queue', to: 'analytics' },
          { from: 'analytics', to: 'analyticsDb' },
        ],
      },
    },
    {
      phase: 'deep-dive',
      title: 'Scaling the database',
      prompt: '90 TB and ~10k reads/s after the cache. How do you store and shard it?',
      answer: `- Use a **distributed KV store** (DynamoDB / Cassandra) with \`code\` as the partition key. With random codes, **hash partitioning** spreads load evenly and gives no hot shards.
- **Replication factor 3** across availability zones for durability and read availability.
- Pick **eventual consistency** for reads. A link read a few ms after creation might miss on a replica, so read-your-writes for the creator can go through the leader or a quorum.
- **Custom aliases** use the same table. A conditional write (\`put if not exists\`) makes taken aliases fail cleanly with 409. Their namespace keeps them clear of generated codes (see key generation).`,
      diagram: {
        updateNodes: [{ id: 'db', label: 'URL Store (KV)' }],
      },
    },
    {
      phase: 'deep-dive',
      title: 'Expiry and cleanup',
      prompt: 'Links can expire. How do you stop serving them, and how do you reclaim space?',
      answer: `- **On read:** if \`expires_at < now\`, return **410 Gone** (and evict it from the cache). This is always correct, even before cleanup runs.
- **Lazy + batch cleanup:** a periodic **cleanup job** scans for expired rows and deletes them in batches off-peak. Many KV stores support **TTL natively** (DynamoDB TTL, Cassandra TTL), which removes the job entirely.
- Optionally return freed codes to the KGS pool. With 3.5T codes this is rarely worth the complexity.`,
      diagram: {
        addNodes: [{ id: 'cleanup', label: 'Cleanup Job', kind: 'service', x: 4, y: 0, note: 'Deletes expired links in batches (or use the store’s native TTL).' }],
        addEdges: [{ from: 'cleanup', to: 'db', label: 'delete expired' }],
      },
    },
    {
      phase: 'tradeoffs',
      title: 'Bottlenecks and trade-offs',
      prompt: 'Wrap up: what breaks first as traffic grows 10×, and which trade-offs did you make?',
      answer: `**What breaks first**
- **Cache capacity / hot keys:** one viral link can overload a single Redis shard. Fix it with a small in-process cache on app servers, or by replicating hot keys.
- **KGS availability:** keep a replica, and give app servers batches big enough to ride out short outages.

**Trade-offs made**
- **302 over 301:** more load in exchange for accurate analytics.
- **Eventual consistency:** high availability and low latency, at the risk of a rare miss right after creation.
- **Pre-generated keys:** simple and collision-free, at the cost of running one more service.
- **NoSQL KV store:** easy horizontal scale, at the cost of no ad-hoc queries. Analytics live in a separate store.

**Extensions to mention:** geo-distributed deployment with a CDN/edge redirect, abuse/malware link scanning, per-user dashboards.`,
    },
  ],
}
