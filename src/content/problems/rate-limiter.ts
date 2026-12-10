import type { Problem } from '../types'

export const rateLimiter: Problem = {
  id: 'rate-limiter',
  title: 'Design a Rate Limiter',
  summary: 'Cap how many requests each client can make (e.g. 100/min) across a fleet of API servers, quickly and fairly, without becoming a bottleneck itself.',
  difficulty: 'beginner',
  tags: ['algorithms', 'Redis', 'API gateway'],
  steps: [
    {
      phase: 'requirements',
      title: 'Functional requirements',
      prompt: 'What exactly should the rate limiter do? Who is limited, by what, and what happens when they hit the limit?',
      hints: ['Limit by what identity: user, IP, API key?', 'What does the client receive when blocked?'],
      answer: `**Core**
- Limit requests per **client identity** (user ID, API key, or IP for anonymous traffic) per **rule**, e.g. 100 req/min per user, 10 logins/min per IP.
- **Multiple rules** can apply to one request (per-user and per-endpoint).
- Blocked requests get **HTTP 429 Too Many Requests** with headers telling the client when to retry.
- Rules are **configurable** without redeploying.
- Works across **many API servers**: the limit is global, not per server.

**Out of scope:** billing/quotas over months, DDoS protection at the network layer (that's a CDN/WAF job).`,
    },
    {
      phase: 'requirements',
      title: 'Non-functional requirements',
      prompt: 'It sits in front of every request. Which qualities matter most?',
      answer: `- **Very low latency:** adds ≤ ~1–2 ms per request. It's on the hot path of *every* call.
- **Highly available:** if the limiter breaks, the API must keep working. **Fail open** (allow traffic) rather than fail closed.
- **Accurate enough:** a few percent over the limit at window edges is acceptable. Perfect accuracy isn't worth the latency.
- **Scales horizontally** with traffic.
- **Clear feedback** to clients so well-behaved ones can back off.`,
    },
    {
      phase: 'estimation',
      title: 'Load and memory',
      prompt: 'Assume 50k requests/s on average (peak 100k) from 10M active clients. How much state does the limiter keep, and how many operations per second does its store handle?',
      answer: `**Operations:** about 1 counter operation per request per rule. With 2 rules per request → **~100k ops/s average, ~200k peak**. One Redis node handles ~100k+ simple ops/s, so plan a **small sharded cluster** (3–6 primaries + replicas).

**Memory:** per client per rule, about key (~40 B) + counter/timestamps (~16 B) + overhead ≈ **~100 B**.
10M clients × 2 rules × 100 B ≈ **2 GB**, which fits comfortably in RAM. Keys expire on their own (TTL), so idle clients cost nothing.

Takeaway: the state is small; the challenge is **latency and correctness under concurrency**, not size.`,
    },
    {
      phase: 'api-data',
      title: 'Where it lives and what clients see',
      prompt: 'Where should the limiter run: client, each API server, or a shared layer? What does a throttled response look like?',
      answer: `**Placement:** never trust the client. Run it **server-side**, ideally as middleware in the **API gateway**, so every service is protected consistently and app code stays clean. (A library inside each service also works but is harder to keep consistent.)

**Response contract**
\`\`\`
HTTP/1.1 429 Too Many Requests
X-RateLimit-Limit: 100
X-RateLimit-Remaining: 0
X-RateLimit-Reset: 1733846460
Retry-After: 17
\`\`\`
Send the \`X-RateLimit-*\` headers on **successful** responses too, so clients can slow down before they hit the wall.`,
    },
    {
      phase: 'api-data',
      title: 'Rules and counter keys',
      prompt: 'How are rules described, and how are counters stored?',
      answer: `**Rules** (config, versioned, hot-reloaded):
\`\`\`yaml
- id: user-default
  match: { authenticated: true }
  key: user_id
  limit: 100
  window: 60s
- id: login-by-ip
  match: { path: /login }
  key: ip
  limit: 10
  window: 60s
\`\`\`

**Counters** (Redis), one key per rule + client (+ window):
\`\`\`
rl:{ruleId}:{clientKey}:{windowStart}  →  count   (TTL = window × 2)
\`\`\`
The key is the only lookup. There are no joins, no scans, and **TTL cleans up** automatically.`,
    },
    {
      phase: 'architecture',
      title: 'Simplest version: in-memory counter',
      prompt: 'Start with one API server. How would you limit requests there?',
      answer: `Keep a **hash map in the server's memory**: \`clientKey → counter\`. On each request, increment; if over the limit, return 429.

It's fast and easy, **but it breaks as soon as you run more than one server**. The load balancer spreads a client's requests across N servers, so each server sees only part of them and the client effectively gets **N × the limit**. Counters also reset whenever a server restarts.

We need **shared state**.`,
      diagram: {
        addNodes: [
          { id: 'client', label: 'Clients', kind: 'client', x: 0, y: 1, note: 'Apps, scripts and browsers calling the API.' },
          { id: 'api', label: 'API Server', kind: 'service', x: 2, y: 1, note: 'Holds request counters in local memory (for now).' },
        ],
        addEdges: [{ from: 'client', to: 'api', label: 'requests' }],
      },
    },
    {
      phase: 'architecture',
      title: 'Shared counters in the gateway',
      prompt: 'Many API servers, one global limit. Where do the counters live, and where does the check happen?',
      answer: `- Move the check into the **API gateway** (the entry point for all traffic). Every request is checked **once**, before it reaches any service.
- Store counters in a **shared, in-memory store: Redis**. It's fast (sub-millisecond), supports atomic \`INCR\` and **TTL**.

**Flow:** request → gateway identifies the client → increments its counter in Redis → under the limit? **forward** to the API servers : **return 429** immediately (the API servers never see it).

API servers are now stateless and can scale freely.`,
      diagram: {
        removeEdges: ['client->api'],
        updateNodes: [{ id: 'api', label: 'API Servers', note: 'Stateless; only see requests the limiter allowed.' }],
        addNodes: [
          { id: 'gateway', label: 'API Gateway', kind: 'lb', x: 1, y: 1, note: 'Single entry point; runs the rate-limit check on every request.' },
          { id: 'redis', label: 'Redis Counters', kind: 'cache', x: 1, y: 2, note: 'Shared counters with atomic increments and TTL.' },
        ],
        addEdges: [
          { from: 'client', to: 'gateway' },
          { from: 'gateway', to: 'api', label: 'allowed' },
          { from: 'gateway', to: 'redis', label: 'count' },
        ],
      },
    },
    {
      phase: 'architecture',
      title: 'Rules without redeploys',
      prompt: 'Product wants to change limits (or add a rule for an abusive client) in minutes. How do rules reach the gateways?',
      answer: `Keep rules in a **config store** (a DB table, or a config service such as etcd/Consul, or files in git pushed by CI).

- Gateways **load rules into memory** at startup and **refresh** them (poll every ~30 s, or get pushed a change notification).
- Rules are read **locally** on every request, never fetched per request.
- Version them, so a bad rule can be rolled back quickly.

Now a rule change takes effect across the fleet within seconds, with no deploy.`,
      diagram: {
        addNodes: [{ id: 'rules', label: 'Rules Config', kind: 'db', x: 1, y: 0, note: 'Versioned rate-limit rules; gateways cache them in memory.' }],
        addEdges: [{ from: 'gateway', to: 'rules', label: 'load rules' }],
      },
    },
    {
      phase: 'deep-dive',
      title: 'Choosing the algorithm',
      prompt: 'Compare token bucket, leaky bucket, fixed window, sliding window log and sliding window counter. Which would you pick?',
      hints: ['What happens at the boundary between two fixed windows?'],
      answer: `| Algorithm | Idea | Pros | Cons |
|---|---|---|---|
| **Token bucket** | Bucket refills at r/s up to capacity b; each request takes a token | Allows short **bursts**; 2 numbers per client | Two parameters to tune |
| **Leaky bucket** | Requests queue and drain at a fixed rate | Smooth output rate | Bursts wait or drop; adds queueing |
| **Fixed window** | Count per calendar minute | Simplest; 1 counter | **Edge burst:** 100 at 0:59 + 100 at 1:00 = 200 in 2 s |
| **Sliding window log** | Store every request timestamp | Exact | Memory grows with traffic |
| **Sliding window counter** ✅ | Current window count + previous window × overlap | Smooth, ~exact, 2 counters | Approximate (assumes even spread) |

**Sliding window counter:** at 15 s into the current minute, estimate = \`current + previous × (45/60)\`. With previous = 80 and current = 30: 30 + 80 × 0.75 = **90** → allowed (limit 100).

**Pick:** **token bucket** when you want to allow bursts (common for APIs, used by AWS and Stripe), **sliding window counter** when you want an even cap. Both are cheap in memory.`,
    },
    {
      phase: 'deep-dive',
      title: 'Race conditions',
      prompt: 'Two gateways handle requests from the same client at the same instant. Each reads count = 99 and lets the request through. How do you prevent this?',
      answer: `The bug is **read-then-write**: "GET count, compare, SET count+1" is not atomic.

Fixes:
- **Atomic increment:** \`INCR key\` returns the new value; compare *after* incrementing. Set \`EXPIRE\` with the first increment (or use \`SET key 0 EX 60 NX\` first).
- For multi-step algorithms (token bucket, sliding window), run the whole check in a **Lua script** in Redis. It executes atomically on the server, in **one round trip**.

**Avoid locks:** a distributed lock per client adds latency and a new failure mode, for no benefit over atomic operations.`,
    },
    {
      phase: 'deep-dive',
      title: 'Scaling and failure',
      prompt: '200k ops/s and the API must stay up even if Redis has problems. How do you scale the counter store and handle its failure?',
      answer: `**Scale:** use a **Redis Cluster**, sharded by key (\`clientKey\` hash). One client's counters always land on the same shard, and load spreads evenly. Add replicas for failover.

**Latency:** keep connection pools warm and run Redis **in the same region/zone** as the gateways. One round trip ≈ < 1 ms.

**When Redis is slow or down:** **fail open**. Use a short timeout (e.g. 5 ms); on timeout, **allow** the request and emit a metric. Limiting is protection, not correctness; blocking all traffic is worse than briefly not limiting.

**Multi-region:** limit per region (simple, slightly generous), or sync counters asynchronously across regions (more accurate, eventually consistent). Strict global limits across regions cost a cross-region round trip, which is rarely worth it.

**Optimisation:** for very hot clients, a gateway can keep a **local token budget** and sync with Redis in batches, trading a little accuracy for far fewer calls.`,
      diagram: {
        updateNodes: [{ id: 'redis', label: 'Redis Cluster', note: 'Sharded by client key, replicated; gateways fail open on timeout.' }],
      },
    },
    {
      phase: 'deep-dive',
      title: 'Observability and tuning',
      prompt: 'How do you know if limits are too strict or too loose, and how do you spot abusive clients?',
      answer: `- Gateways publish a **throttle event** for each 429 (client, rule, endpoint) to a **queue**, asynchronously so it adds no latency.
- A **monitoring** pipeline aggregates these into dashboards and alerts: top throttled clients, 429 rate per rule, and requests allowed while Redis was failing open.
- Use the data to **tune rules**, e.g. a rule throttling many paying customers is too strict.
- Offer **shadow mode** for new rules: count and log "would have blocked" without blocking, then turn enforcement on once the numbers look right.`,
      diagram: {
        addNodes: [
          { id: 'events', label: 'Throttle Events', kind: 'queue', x: 2, y: 2, note: 'Async stream of 429s and fail-open events.' },
          { id: 'monitoring', label: 'Monitoring', kind: 'service', x: 3, y: 2, note: 'Dashboards and alerts used to tune rules and spot abuse.' },
        ],
        addEdges: [
          { from: 'gateway', to: 'events', label: '429 events' },
          { from: 'events', to: 'monitoring' },
        ],
      },
    },
    {
      phase: 'tradeoffs',
      title: 'Bottlenecks and trade-offs',
      prompt: 'Wrap up: what are the weak points, and which trade-offs did you make?',
      answer: `**Weak points**
- **Redis on the hot path:** every request costs one round trip. Mitigate with co-location, Lua scripts (one call), and local budgets for hot clients.
- **Hot keys:** one very busy client (or a shared NAT IP) hammers a single shard. Use local budgets, or split the key across sub-counters.
- **Identity:** limiting by IP punishes users behind shared NATs, and attackers rotate IPs. Prefer API keys or user IDs where possible.

**Trade-offs made**
- **Fail open:** availability over strict enforcement.
- **Approximate algorithms:** sliding window counter or token bucket instead of an exact log, saving memory and latency for a little accuracy.
- **Central check at the gateway:** consistent and simple, but the gateway must be highly available and scaled itself.
- **Per-region limits:** low latency, but slightly generous globally.`,
    },
  ],
}
