import type { Problem } from '../types'

export const keyValueStore: Problem = {
  id: 'key-value-store',
  title: 'Design a Key-Value Store',
  summary: 'A distributed, highly available key-value database in the style of Amazon Dynamo / Cassandra: partitioning, replication, quorums and failure handling.',
  difficulty: 'advanced',
  tags: ['CAP', 'quorums', 'replication'],
  steps: [
    {
      phase: 'requirements',
      title: 'Functional requirements',
      prompt: 'What operations does the store support, and what are the size limits?',
      answer: `**Core API**
- \`put(key, value)\`
- \`get(key) → value\`
- \`delete(key)\`

**Limits to agree on:** keys are small (< 256 B), values up to ~**1 MB** (bigger blobs go to object storage). No secondary indexes, range queries or transactions, just lookups by key.

**Out of scope:** SQL, joins, multi-key transactions.`,
    },
    {
      phase: 'requirements',
      title: 'Non-functional requirements and CAP',
      prompt: 'The data will live on many machines and the network can split them. Do you favour consistency or availability?',
      hints: ['CAP: during a network partition you must choose between C and A.'],
      answer: `- **Scale:** grow to hundreds of nodes by adding machines.
- **Low latency:** single-digit milliseconds at the 99th percentile.
- **Durability:** no acknowledged write is lost.
- **High availability:** reads and writes keep working when nodes fail.

**CAP choice:** network partitions *will* happen, so it's really **C vs A during a partition**. For a shopping cart or session store, **availability wins** ("always writable"). So design an **AP system with tunable consistency**, like Dynamo and Cassandra.

(A bank ledger would choose **CP**: reject writes rather than risk inconsistency. Say which one you are building and why.)`,
    },
    {
      phase: 'estimation',
      title: 'Size and cluster',
      prompt: 'Assume 10 billion keys with 10 KB average values, 100k reads/s and 50k writes/s, and 3 copies of everything. How many nodes?',
      answer: `**Data:** 10B × 10 KB = **100 TB**. With **3 replicas** → **300 TB** raw.

**Nodes by storage:** with 8 TB disks kept at ~50% full (room for compaction, growth, rebalancing) → 4 TB usable → 300 / 4 ≈ **75 nodes**, round up to ~**100**.

**Nodes by traffic:** each write goes to 3 replicas → 150k replica writes/s; reads at quorum touch 2 → 200k replica reads/s. Spread over 100 nodes → ~3.5k ops/s per node, comfortably within an SSD node's capacity.

Takeaway: **storage drives the node count**, not throughput. Partitioning and replication are the core of the design.`,
    },
    {
      phase: 'api-data',
      title: 'API with consistency options',
      prompt: 'How do clients choose consistency, and how do they handle conflicting versions?',
      answer: `\`\`\`
get(key, consistency = ONE | QUORUM | ALL)
  → { values: [v1, v2?], context }      // >1 value if versions conflict

put(key, value, context?, consistency = ONE | QUORUM | ALL)
delete(key, context?)                    // writes a tombstone
\`\`\`
- **Consistency per request:** a cart read can use ONE (fast), a checkout read QUORUM (safer).
- **Context** carries the version (e.g. a vector clock) that the client read. Passing it back on \`put\` tells the store which version this write supersedes, which is how conflicts get resolved.
- **Delete** writes a **tombstone** instead of removing data, so replicas that missed the delete don't bring the key back.`,
    },
    {
      phase: 'api-data',
      title: 'Storage engine on each node',
      prompt: 'Each node stores terabytes on disk and takes thousands of writes per second. How should it store data?',
      hints: ['Random disk writes are slow; sequential writes are fast.'],
      answer: `Use a **log-structured merge tree (LSM)**, as in Cassandra, RocksDB and LevelDB:

**Write path**
1. Append to a **commit log** on disk (sequential, for durability).
2. Insert into the **memtable**, a sorted in-memory structure.
3. When the memtable is full, flush it to disk as an immutable sorted file: an **SSTable**.

**Read path:** memtable → newest SSTables → older ones. A **Bloom filter** per SSTable skips files that definitely don't have the key, and a sparse index finds the block quickly.

**Compaction** merges SSTables in the background, dropping overwritten values and expired tombstones.

Writes are always sequential and fast. Reads cost a little more, but Bloom filters and caches keep them quick.`,
    },
    {
      phase: 'architecture',
      title: 'One server',
      prompt: 'Start simple: how would a single-machine key-value store work?',
      answer: `One **server** holds a hash map in memory, backed by the storage engine on disk.

It's fast and simple, but:
- **Capacity** is capped at one machine's disk (we need 300 TB).
- It's a **single point of failure**: if the machine dies, the data is unavailable (or lost).

We need to **partition** data across machines and **replicate** it.`,
      diagram: {
        addNodes: [
          { id: 'client', label: 'Clients', kind: 'client', x: 0, y: 1, note: 'Services calling get/put/delete.' },
          { id: 'nodeA', label: 'KV Server', kind: 'db', x: 2, y: 1, note: 'Memory + LSM storage on one machine.' },
        ],
        addEdges: [{ from: 'client', to: 'nodeA', label: 'get / put' }],
      },
    },
    {
      phase: 'architecture',
      title: 'Partition with consistent hashing',
      prompt: 'Spread 100 TB across many nodes so that adding or removing a node moves as little data as possible.',
      hints: ['Why is hash(key) mod N a bad idea when N changes?'],
      answer: `**Why not \`hash(key) mod N\`?** Changing N remaps **almost every key**, a massive data shuffle.

**Consistent hashing:**
- Map node IDs and keys onto the same **hash ring** (0 … 2¹²⁸).
- A key belongs to the **first node clockwise** from its position.
- Adding a node takes over only the keys between it and its predecessor, about **1/N of the data**.

**Virtual nodes:** each physical node owns **many small ranges** (e.g. 256 tokens) instead of one big one. Load spreads evenly, and when a node leaves, its load is shared across *all* nodes, not just its neighbour. Bigger machines can take more vnodes.

A **request router** (or a smart client library) hashes the key and sends the request to the owner.`,
      diagram: {
        removeEdges: ['client->nodeA'],
        updateNodes: [{ id: 'nodeA', label: 'Node A', x: 3, y: 0, note: 'Owns a set of ranges (vnodes) on the hash ring.' }],
        addNodes: [
          { id: 'router', label: 'Request Router', kind: 'lb', x: 1, y: 1, note: 'Hashes the key and finds its owners on the ring.' },
          { id: 'nodeB', label: 'Node B', kind: 'db', x: 3, y: 1, note: 'Owns other ranges of the ring.' },
          { id: 'nodeC', label: 'Node C', kind: 'db', x: 3, y: 2, note: 'Owns other ranges of the ring.' },
        ],
        addEdges: [
          { from: 'client', to: 'router' },
          { from: 'router', to: 'nodeA', label: 'hash(key)' },
          { from: 'router', to: 'nodeB' },
          { from: 'router', to: 'nodeC' },
        ],
      },
    },
    {
      phase: 'architecture',
      title: 'Replication',
      prompt: 'Each key lives on one node. How do you survive that node failing?',
      answer: `**Replicate each key to N nodes** (typically **N = 3**): the owner plus the next **N − 1 distinct physical nodes** clockwise on the ring (skipping vnodes of the same machine). This list is the key's **preference list**.

- Place replicas in **different racks / availability zones**, so one power or network failure can't take out all copies.
- Any replica can take writes (**leaderless**), which is what keeps the system available. The price is that replicas can disagree, so we need quorums and conflict resolution (next).`,
      diagram: {
        addEdges: [
          { from: 'nodeA', to: 'nodeB', label: 'replica' },
          { from: 'nodeB', to: 'nodeC', label: 'replica' },
        ],
      },
    },
    {
      phase: 'deep-dive',
      title: 'Quorums: tuning consistency',
      prompt: 'With N = 3 replicas, how many must confirm a write (W) and answer a read (R)? What do different choices give you?',
      hints: ['When are a read set and a write set guaranteed to overlap?'],
      answer: `A coordinator sends each request to all N replicas and waits for **W** acks (write) or **R** responses (read).

**If R + W > N**, every read set overlaps every write set, so a read sees at least one copy of the latest acknowledged write.

| N, W, R | Behaviour |
|---|---|
| 3, 2, 2 | **Balanced default**: strong-ish consistency, tolerates 1 node down |
| 3, 1, 3 | Fast writes, slow reads |
| 3, 3, 1 | Fast reads, writes fail if any replica is down |
| 3, 1, 1 | Fastest and most available, but only **eventual** consistency |

Latency is set by the **slowest of the W (or R)** responses you wait for, so smaller W/R means lower tail latency. The read returns the newest version among the R responses; it also fixes stale replicas it noticed (**read repair**).`,
    },
    {
      phase: 'deep-dive',
      title: 'Conflicting versions',
      prompt: 'Two clients write the same key on different replicas during a partition. When it heals, which value wins?',
      answer: `**Last-write-wins (LWW):** every write carries a timestamp, and the highest wins. It's simple (Cassandra uses it) but **silently drops** one update, and clock skew can pick the "wrong" one. It's fine when overwrites are acceptable.

**Vector clocks** (Dynamo): each version carries \`[(node, counter), …]\`.
- If one clock **descends** from the other, the newer one wins automatically.
- If they're **concurrent** (neither descends), keep **both** as siblings and return both to the client on \`get\`. The application **merges** them, e.g. a shopping cart takes the union of items, then writes back with the merged context.

Choose LWW for simplicity, vector clocks (or CRDTs) when losing an update is unacceptable.`,
    },
    {
      phase: 'deep-dive',
      title: 'Membership and failure detection',
      prompt: 'With 100 nodes and no leader, how does every node know who is in the cluster and who is down?',
      answer: `**Gossip protocol:**
- Every second, each node exchanges its **membership list** (node, heartbeat counter, ring tokens) with a few random peers.
- Information spreads to the whole cluster in **O(log N)** rounds, with no central coordinator to fail.
- If a node's heartbeat hasn't increased for a while, peers **suspect** it is down (a phi-accrual detector adapts to network conditions).

Every node (and the router) holds a local copy of the **ring membership**: which node owns which ranges. Adding or removing nodes is an admin operation that gossips the new ring.

Separate "temporarily unreachable" from "permanently gone". Don't rebalance terabytes because of a 30-second network blip.`,
      diagram: {
        addNodes: [{ id: 'ring', label: 'Ring Membership', kind: 'cache', x: 1, y: 0, note: 'Gossiped view of nodes, health and token ownership.' }],
        addEdges: [{ from: 'router', to: 'ring', label: 'who owns key?' }],
      },
    },
    {
      phase: 'deep-dive',
      title: 'Temporary failures: hinted handoff',
      prompt: 'Node C is unreachable for 5 minutes, and a write for one of its keys needs W = 2. Do you reject the write?',
      answer: `No, not if availability is the goal. Use a **sloppy quorum**:

1. The write goes to the first **N healthy** nodes on the ring, even if one of them (say **Node D**) is not in the key's preference list.
2. Node D stores the write with a **hint**: "this belongs to Node C".
3. When gossip shows C is back, D **hands off** the hinted writes to C and deletes them.

Writes keep succeeding during short outages. The price is that R + W > N no longer guarantees overlap while hints are outstanding, so consistency is weaker until the handoff completes.`,
      diagram: {
        addNodes: [{ id: 'nodeD', label: 'Node D', kind: 'db', x: 3, y: 3, note: 'Temporarily stores writes for unreachable Node C, with hints.' }],
        addEdges: [{ from: 'router', to: 'nodeD', label: 'hinted write' }],
      },
    },
    {
      phase: 'deep-dive',
      title: 'Permanent failures: anti-entropy',
      prompt: 'A replica missed writes for days, or a disk failed and was replaced. How do replicas find and fix differences without comparing terabytes?',
      answer: `**Merkle trees:**
- Each node builds a hash tree per key range: leaves hash buckets of keys, parents hash their children, up to a single root hash.
- Two replicas compare **roots**. If they're equal, the whole range matches. If not, they walk down only the **differing branches**, to the few buckets that disagree, and sync just those keys.

Data transferred is proportional to the **differences**, not the dataset. Run this **anti-entropy repair** in the background (e.g. weekly), alongside read repair and hinted handoff:

| Mechanism | Fixes |
|---|---|
| Read repair | Stale replicas a read happened to notice |
| Hinted handoff | Writes missed during short outages |
| Merkle anti-entropy | Everything else, eventually |`,
    },
    {
      phase: 'deep-dive',
      title: 'Adding capacity',
      prompt: 'The cluster is 80% full. How do you add 20 nodes without downtime?',
      answer: `1. New nodes join and are assigned **vnode tokens** across the ring (taking a small slice from every existing node).
2. For each range they now own, they **stream data** from the current replicas in the background, throttled so production traffic isn't hurt.
3. Writes for moving ranges go to **both** old and new owners during the transfer.
4. When streaming completes, the ring update is gossiped, the new nodes serve reads, and old owners **clean up** the ranges they gave away.

Because of vnodes, the data moved is about **20/120 ≈ 17%** of the total, spread across *all* nodes, so no single node becomes a hotspot. Scale out **before** disks are full: compaction and streaming both need free space.`,
    },
    {
      phase: 'tradeoffs',
      title: 'Bottlenecks and trade-offs',
      prompt: 'Wrap up: what are the weak spots, and which trade-offs did you make?',
      answer: `**Weak spots**
- **Hot keys:** one very popular key always lands on the same N replicas. Cache it in front, or split it (key + suffix) when the application allows.
- **Tail latency:** slow replicas hurt p99. Use speculative retries (ask another replica if the first is slow).
- **Compaction** competes with traffic for disk I/O, so throttle it and keep free space.

**Trade-offs made**
- **AP over CP:** always writable, but readers may see stale data or conflicting versions.
- **Tunable quorums (N, R, W):** the application picks the latency/consistency balance per request.
- **Leaderless replication:** no failover pauses, but conflicts need LWW or vector clocks.
- **LSM storage:** very fast writes, at the cost of read amplification and background compaction.
- **Gossip:** no central coordinator to fail, but membership changes spread over seconds rather than instantly.`,
    },
  ],
}
