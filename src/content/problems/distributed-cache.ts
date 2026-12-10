import type { Problem } from '../types'

export const distributedCache: Problem = {
  id: 'distributed-cache',
  title: 'Design a Distributed Cache',
  summary: 'A Memcached/Redis-style cache cluster in front of your databases: sub-millisecond reads, sharding, eviction, failover, and surviving stampedes and hot keys.',
  difficulty: 'advanced',
  tags: ['consistent hashing', 'replication', 'eviction'],
  steps: [
    {
      phase: 'requirements',
      title: 'Functional requirements',
      prompt: 'What operations does the cache offer, and what is it used for?',
      answer: `**Purpose:** a shared in-memory cache used by many services to avoid repeated database reads (and to hold sessions, rate-limit counters, computed results).

**Core API**
- \`get(key)\`, \`set(key, value, ttl)\`, \`delete(key)\`
- Batch \`mget\` and atomic \`incr\` are common extras.

**Behaviour**
- Entries **expire** after their TTL.
- When memory is full, **evict** something (the cache may forget data at any time; the database is the source of truth).

**Out of scope:** persistence guarantees, rich data types (Redis lists/sets), cross-key transactions.`,
    },
    {
      phase: 'requirements',
      title: 'Non-functional requirements',
      prompt: 'A cache exists to be fast. What else matters?',
      answer: `- **Latency:** **sub-millisecond** for get/set inside the data centre.
- **Throughput:** millions of operations per second across the cluster.
- **Scale horizontally:** add nodes to add memory and throughput.
- **High availability:** losing a node must not take down the services using it, or flood the database.
- **Consistency:** eventual is acceptable. Stale data for a few seconds is fine, as long as it's bounded (TTL) and writes invalidate it.`,
    },
    {
      phase: 'estimation',
      title: 'Memory and throughput',
      prompt: 'Assume 2 TB of hot data, 1M reads/s and 100k writes/s. How many cache nodes?',
      answer: `**Memory:** a node with 64 GB RAM gives ~**50 GB usable** (OS, fragmentation and connection buffers take the rest).
2 TB / 50 GB ≈ **40 shards**. With **1 replica each** → **80 nodes**.

**Throughput:** 1.1M ops/s / 40 primaries ≈ **~28k ops/s per shard**. A single Redis/Memcached node handles 100k+ simple ops/s, so there's plenty of headroom. Replicas can also serve reads.

**Network:** 1M reads/s × ~1 KB values ≈ **1 GB/s** across the cluster, which is spread over 40+ NICs.

Takeaway: **memory sets the node count**. Throughput is rarely the limit for a cache.`,
    },
    {
      phase: 'api-data',
      title: 'Client API and protocol',
      prompt: 'How do services talk to the cache, and what should the API look like to keep latency low?',
      answer: `- A small **binary or text protocol over TCP** (like Memcached's or Redis's RESP), with **persistent, pooled connections**. Opening a connection per request would cost more than the lookup.
- **Pipelining and batching:** \`mget(k1…k100)\` saves 99 network round trips.
- A **client library** in each service handles connection pools, key hashing (which shard), timeouts and retries.

\`\`\`
get(key)                 → value | miss
set(key, value, ttl)     → ok
delete(key)              → ok
mget(keys[])             → values[]
\`\`\`
Use **short timeouts** (a few ms): a slow cache should be treated as a miss, not wait on it.`,
    },
    {
      phase: 'api-data',
      title: 'Inside one node: LRU and TTL',
      prompt: 'How does a single cache node look up, evict and expire entries in O(1)?',
      hints: ['Which two data structures together give O(1) lookup and O(1) "least recently used"?'],
      answer: `**Hash map + doubly linked list = LRU cache**
- The **hash map** gives \`key → node\` lookup in O(1).
- The **list** keeps entries in usage order: on every get/set, move the entry to the head. When memory is full, **evict from the tail** (least recently used), all O(1).

**Other eviction policies:** **LFU** (keeps frequently used items, better for skewed workloads), random, or TTL-based. Redis approximates LRU/LFU by sampling a few keys, which saves memory.

**Expiry:**
- **Lazy:** check the TTL on read; if expired, delete it and return a miss.
- **Active:** a background job samples keys and deletes expired ones, so unread expired keys don't waste memory.

**Memory:** allocate in size classes (slabs) to avoid fragmentation.`,
    },
    {
      phase: 'architecture',
      title: 'One cache node',
      prompt: 'Draw the simplest design: an app, a cache and a database.',
      answer: `**Cache-aside** with one cache node:
1. The app reads the **cache** first.
2. On a miss, it reads the **database** and writes the result into the cache with a TTL.
3. On an update, it writes the DB and **deletes** the cache key.

This works until the data outgrows one machine's memory, and that one node is a **single point of failure**: if it dies, every read hits the database at once.`,
      diagram: {
        addNodes: [
          { id: 'app', label: 'App Servers', kind: 'service', x: 0, y: 1, note: 'Services using the cache through a client library.' },
          { id: 'shardA', label: 'Cache Node', kind: 'cache', x: 2, y: 0, note: 'In-memory hash map with LRU eviction and TTL.' },
          { id: 'db', label: 'Database', kind: 'db', x: 0, y: 3, note: 'Source of truth; slower and more expensive to read.' },
        ],
        addEdges: [
          { from: 'app', to: 'shardA', label: 'get / set' },
          { from: 'app', to: 'db', label: 'on miss' },
        ],
      },
    },
    {
      phase: 'architecture',
      title: 'Shard with consistent hashing',
      prompt: '2 TB will not fit on one node. How do you spread keys over 40 nodes so that adding a node does not invalidate the whole cache?',
      hints: ['What happens to hash(key) mod N when N goes from 40 to 41?'],
      answer: `**\`hash(key) mod N\` is a trap:** changing N remaps nearly every key, so the cache is effectively **emptied** and the database gets hammered.

**Consistent hashing** (with virtual nodes): nodes and keys sit on a hash ring, and a key belongs to the next node clockwise. Adding or removing a node moves only **~1/N** of the keys.

**Where the routing happens:**
- **Client-side** (Memcached style): the client library knows the ring and talks to shards directly. It's fastest, with no extra hop.
- **Proxy** (Twemproxy, Envoy): simpler clients, one extra hop.
- **Server-side** (Redis Cluster): any node can answer "that key lives on node B" (a \`MOVED\` redirect), and clients cache the slot map.

We'll use client-side routing.`,
      diagram: {
        removeEdges: ['app->shardA'],
        updateNodes: [{ id: 'shardA', label: 'Shard A', note: 'Owns a slice of the hash ring.' }],
        addNodes: [
          { id: 'shardB', label: 'Shard B', kind: 'cache', x: 2, y: 1, note: 'Owns another slice of the ring.' },
          { id: 'shardC', label: 'Shard C', kind: 'cache', x: 2, y: 2, note: '… and so on, ~40 shards in total.' },
        ],
        addEdges: [
          { from: 'app', to: 'shardA', label: 'hash(key)' },
          { from: 'app', to: 'shardB' },
          { from: 'app', to: 'shardC' },
        ],
      },
    },
    {
      phase: 'architecture',
      title: 'Replicas',
      prompt: 'If a shard dies, all its keys miss at once and those reads land on the database. How do you avoid that?',
      answer: `Give each shard a **replica** on a different machine (and rack/zone):

- The primary **replicates asynchronously** to its replica. Writes stay fast, at the risk of losing the last few writes on failover (acceptable for a cache).
- If the primary dies, the replica is **promoted** and already has (almost) all the data, so the hit rate barely drops.
- Replicas can also **serve reads** to spread load, with slightly staler data.

Without replicas, losing a shard means 1/40 of all reads suddenly go to the database: often enough to overload it (a **cascading failure**).`,
      diagram: {
        addNodes: [
          { id: 'replicaA', label: 'Replica A', kind: 'cache', x: 3, y: 0, note: 'Async copy of Shard A; promoted if A fails.' },
          { id: 'replicaB', label: 'Replica B', kind: 'cache', x: 3, y: 1, note: 'Async copy of Shard B.' },
          { id: 'replicaC', label: 'Replica C', kind: 'cache', x: 3, y: 2, note: 'Async copy of Shard C.' },
        ],
        addEdges: [
          { from: 'shardA', to: 'replicaA', label: 'async' },
          { from: 'shardB', to: 'replicaB', label: 'async' },
          { from: 'shardC', to: 'replicaC', label: 'async' },
        ],
      },
    },
    {
      phase: 'deep-dive',
      title: 'Caching patterns and consistency',
      prompt: 'Compare cache-aside, read-through, write-through and write-behind. How do you keep the cache consistent with the database?',
      answer: `| Pattern | How | Good for | Watch out |
|---|---|---|---|
| **Cache-aside** ✅ | App reads cache, loads DB on miss | Most apps; cache can fail safely | Miss path is slower |
| **Read-through** | Cache loads from DB itself | Simpler app code | Cache must know the DB |
| **Write-through** | Write cache + DB synchronously | Cache always fresh | Slower writes, caches unread data |
| **Write-behind** | Write cache, DB later (async) | Very fast writes | **Data loss** if cache dies |

**Keeping it consistent (cache-aside):**
- On update, **write the DB, then delete the key**, rather than setting the new value, so two racing writers can't leave an old value behind.
- A rare race remains (a reader loads the old value just before the delete and writes it back after). **TTL bounds** how long that stale value lives, and a short delayed second delete closes most of the window.
- For stricter needs, invalidate from the DB's change stream (CDC) instead of the app.`,
    },
    {
      phase: 'deep-dive',
      title: 'Cache stampede',
      prompt: 'A very popular key expires, and 10,000 requests miss at the same moment. What happens, and how do you prevent it?',
      hints: ['Does every one of those requests need to query the database?'],
      answer: `All 10,000 requests miss and **all of them query the database** for the same row at once. That's a **thundering herd**, and it can take the DB down.

Fixes (often combined):
- **Request coalescing** ("single flight"): only **one** request per key loads from the DB; the others wait for its result. Do it in-process, or with a short lock key in the cache (\`SET lock:key NX EX 5\`).
- **Early refresh:** refresh a hot key in the background *before* it expires (e.g. probabilistically, as expiry approaches), so it never actually misses.
- **TTL jitter:** add ±10% random jitter, so keys written together don't all expire together.
- **Serve stale while revalidating:** keep the old value briefly and return it while one request refreshes.`,
    },
    {
      phase: 'deep-dive',
      title: 'Hot keys',
      prompt: 'One key (a celebrity profile, a flash sale) gets 200k reads/s. All of it lands on one shard. What do you do?',
      answer: `Consistent hashing sends every request for a key to the **same shard**, so one hot key can overload one node while the rest sit idle.

- **Local (L1) cache in the app:** keep very hot keys in each app server's memory for a few seconds. 200k reads/s across 100 app servers become ~100 cache reads/s, at the cost of a few seconds of staleness.
- **Replicate the hot key:** store copies under \`key#1 … key#k\` on different shards, and readers pick one at random.
- **Read from replicas** for that shard.
- **Detect** hot keys automatically (client-side sampling, or the server's hot-key stats), so you don't rely on guessing.`,
      diagram: {
        addNodes: [{ id: 'l1', label: 'Local L1 Cache', kind: 'cache', x: 0, y: 0, note: 'Tiny in-process cache for the hottest keys (seconds of TTL).' }],
        addEdges: [{ from: 'app', to: 'l1', label: 'hot keys' }],
      },
    },
    {
      phase: 'deep-dive',
      title: 'Failure detection and failover',
      prompt: 'A primary shard stops responding. Who notices, who decides to promote the replica, and how do clients find out?',
      answer: `A **cluster manager** (Redis Sentinel, a ZooKeeper/etcd-based coordinator, or Redis Cluster's built-in gossip):
1. Health-checks every node (heartbeats).
2. When a **majority** of observers agree a primary is down (to avoid acting on one observer's network blip), it **promotes the replica**.
3. Publishes the updated **shard map**; clients refresh it (subscribe, or on the next \`MOVED\` / connection error).

**Split brain:** if the old primary was only cut off and comes back, it must step down. Use epochs/generation numbers so clients and replicas ignore the stale primary.

While failover runs (seconds), clients treat that shard as **misses** and fall back to the DB, ideally with coalescing and a circuit breaker so the DB isn't flooded.`,
      diagram: {
        addNodes: [{ id: 'manager', label: 'Cluster Manager', kind: 'service', x: 1, y: 0, note: 'Health checks, replica promotion, shard map (Sentinel / etcd).' }],
        addEdges: [
          { from: 'app', to: 'manager', label: 'shard map' },
          { from: 'manager', to: 'shardA', label: 'health' },
        ],
      },
    },
    {
      phase: 'deep-dive',
      title: 'Adding capacity',
      prompt: 'The cluster is near full and evicting too much. How do you add shards without wrecking the hit rate?',
      answer: `- With consistent hashing and vnodes, a new shard takes **~1/N** of the keyspace from *all* existing shards.
- **Without migration** (Memcached style): moved keys simply miss and reload from the DB. Hit rate dips by ~1/N briefly. Add shards **one at a time**, off-peak, so the DB never sees a big spike.
- **With migration** (Redis Cluster): slots are moved key by key in the background, while clients follow redirects (\`ASK\` / \`MOVED\`). No miss spike, but more complex.

Watch the **eviction rate** and **hit ratio** to decide when to scale. Rising evictions with a falling hit ratio means the working set no longer fits.`,
    },
    {
      phase: 'tradeoffs',
      title: 'Bottlenecks and trade-offs',
      prompt: 'Wrap up: what can go wrong, and which trade-offs did you make?',
      answer: `**What can go wrong**
- **The cache becomes load-bearing:** the DB can no longer handle traffic without it. Plan for a cold cache (warm-up, coalescing, circuit breakers).
- **Hot keys and stampedes** concentrate load. L1 caches, coalescing and jitter are your defences.
- **Stale data** after missed invalidations. TTLs are the safety net.

**Trade-offs made**
- **Cache-aside + delete on write:** simple and safe, but each miss is slower and there's a small staleness window.
- **Async replication:** fast writes, but a failover can lose a few recent writes (fine for a cache).
- **Client-side sharding:** no extra hop, but every client must know the shard map.
- **LRU/LFU eviction:** bounded memory, but the cache may drop data the app still wants.`,
    },
  ],
}
