import type { Problem } from '../types'

export const webCrawler: Problem = {
  id: 'web-crawler',
  title: 'Design a Web Crawler',
  summary: 'Crawl a billion pages a month for a search index: politely, without duplicates or traps, and keep pages fresh.',
  difficulty: 'advanced',
  tags: ['queues', 'dedup', 'politeness'],
  steps: [
    {
      phase: 'requirements',
      title: 'Functional requirements',
      prompt: 'What does the crawler need to do? What is it for, and what does it produce?',
      hints: ['Who consumes the crawled pages?', 'Where do the first URLs come from?'],
      answer: `**Purpose:** collect web pages for a **search engine index** (ask; it could also be for archiving or data mining, which changes priorities).

**Core**
- Start from a set of **seed URLs**.
- Download pages, **extract links**, and add new URLs to crawl.
- **Store** page content for the indexer.
- **Recrawl** pages periodically to keep them fresh.

**Constraints to confirm:** HTML only (no images/video), respect **robots.txt**, skip duplicates.

**Out of scope:** the indexer and ranking themselves, rendering JavaScript-heavy pages (mention it as an extension).`,
    },
    {
      phase: 'requirements',
      title: 'Non-functional requirements',
      prompt: 'Which qualities matter most for a crawler running against the open web?',
      answer: `- **Scale:** billions of pages, so it must be distributed and parallel.
- **Politeness:** don't overload any website. Limit requests per host and obey robots.txt. An impolite crawler gets blocked (or causes outages).
- **Robustness:** the web is hostile and messy: malformed HTML, slow servers, infinite **crawler traps**, huge files.
- **Freshness:** popular pages change often and should be recrawled sooner.
- **Extensibility:** easy to add new content types or processing steps later.`,
    },
    {
      phase: 'estimation',
      title: 'Throughput',
      prompt: 'Target: 1 billion pages per month. How many pages per second, and how much bandwidth?',
      answer: `1 month ≈ 30 × 86,400 ≈ **2.6M seconds**.

| | Value |
|---|---|
| Pages/s | 1B / 2.6M ≈ **~400 pages/s** (peak ~800) |
| Avg page size | **~500 KB** (HTML + headers) |
| Bandwidth | 400 × 500 KB ≈ **200 MB/s ≈ 1.6 Gbps** |

A single fetcher thread spends most of its time **waiting on the network** (~0.5–1 s per page), so you need **hundreds to thousands of concurrent fetches**, spread over many machines. This is I/O-bound, not CPU-bound.`,
    },
    {
      phase: 'estimation',
      title: 'Storage',
      prompt: 'How much storage for page content and for remembering which URLs you have seen?',
      answer: `**Content:** 1B × 500 KB = **500 TB/month**. Compressed (~5×) ≈ 100 TB/month; over 5 years with recrawls overwriting old copies, plan for **petabytes** in object storage.

**Seen URLs:** say 10B URLs discovered. Storing an 8-byte hash each → **80 GB**, which fits on a few machines but is too big for every fetcher's memory. A **Bloom filter** at ~1% false positives needs ~10 bits per URL → **~12 GB**, small enough to keep in memory.

**Metadata** (URL, last crawl time, content hash, status): ~100 B × 10B ≈ **1 TB** in a database.`,
    },
    {
      phase: 'api-data',
      title: 'Core data structures',
      prompt: 'There is no public API here. What are the key internal data structures?',
      answer: `- **URL Frontier:** the to-do list of URLs to fetch, with **priority** and **per-host scheduling** (most of the design lives here).
- **Seen-URL set:** has this *URL* been queued before? (Bloom filter + DB.)
- **Seen-content set:** has this *content* been stored before? (Hash of normalised page, e.g. 64-bit SimHash for near-duplicates.)
- **Robots cache:** \`host → robots.txt rules\`, refreshed daily.
- **Page metadata**
\`\`\`
url_hash (PK), url, host, last_fetched, next_fetch,
http_status, content_hash, change_rate
\`\`\`
- **Content store:** compressed HTML in object storage, keyed by content hash.`,
    },
    {
      phase: 'architecture',
      title: 'The basic crawl loop',
      prompt: 'Sketch the simplest loop that turns seed URLs into downloaded pages and new URLs.',
      answer: `1. **Seed URLs** go into the **URL frontier**.
2. **Fetchers** take a URL from the frontier and download it from **the web**.
3. Raw HTML is saved to the **content store**.
4. The **parser** extracts links, normalises them (absolute URLs, lowercase host, strip fragments), and adds them back to the frontier.

Repeat forever. This works for a toy crawl, but it **fetches the same URLs again and again**, ignores robots.txt, and would hammer whichever site has the most links.`,
      diagram: {
        addNodes: [
          { id: 'seeds', label: 'Seed URLs', kind: 'external', x: 0, y: 1, note: 'Hand-picked starting points (popular sites, sitemaps).' },
          { id: 'frontier', label: 'URL Frontier', kind: 'queue', x: 1, y: 1, note: 'URLs waiting to be fetched.' },
          { id: 'fetcher', label: 'Fetchers', kind: 'service', x: 2, y: 1, note: 'Download pages over HTTP, many in parallel.' },
          { id: 'web', label: 'The Web', kind: 'external', x: 2, y: 0, note: 'Millions of independent web servers.' },
          { id: 'content', label: 'Content Store', kind: 'storage', x: 3, y: 1, note: 'Compressed HTML for the indexer (object storage).' },
          { id: 'parser', label: 'Parser', kind: 'service', x: 2, y: 2, note: 'Extracts and normalises links from each page.' },
        ],
        addEdges: [
          { from: 'seeds', to: 'frontier' },
          { from: 'frontier', to: 'fetcher', label: 'next URL' },
          { from: 'fetcher', to: 'web', label: 'HTTP GET' },
          { from: 'fetcher', to: 'content', label: 'HTML' },
          { from: 'fetcher', to: 'parser' },
          { from: 'parser', to: 'frontier', label: 'links' },
        ],
      },
    },
    {
      phase: 'architecture',
      title: 'Skip URLs already seen',
      prompt: 'Most extracted links point to pages you have already queued or fetched. How do you avoid fetching them again?',
      answer: `Put a **URL dedup** step between the parser and the frontier:

1. Normalise the URL (so \`HTTP://Example.com/a#top\` and \`http://example.com/a\` match).
2. Check the **Bloom filter**: "definitely new" → add to the frontier and the filter. "Maybe seen" → drop it (or confirm against the metadata DB if missing a page matters).

A Bloom filter never says "new" for a URL it has seen, so duplicates are never fetched. The ~1% false positives mean a few new URLs are skipped, which is acceptable for a crawler.

On a typical page, **most links are already known**, so this filter removes most of the frontier's load.`,
      diagram: {
        removeEdges: ['parser->frontier'],
        addNodes: [{ id: 'dedup', label: 'URL Dedup', kind: 'cache', x: 1, y: 2, note: 'Bloom filter of seen URLs; only new ones reach the frontier.' }],
        addEdges: [
          { from: 'parser', to: 'dedup', label: 'links' },
          { from: 'dedup', to: 'frontier', label: 'new only' },
        ],
      },
    },
    {
      phase: 'architecture',
      title: 'DNS and robots.txt',
      prompt: 'Before fetching a URL, the fetcher needs two things about its host. What are they, and why cache them?',
      answer: `- **DNS resolution:** turning a hostname into an IP can take 10–200 ms and DNS servers rate-limit you. At 400+ pages/s a **local DNS cache** (with TTLs respected) removes a major bottleneck.
- **robots.txt:** each site's rules for crawlers (disallowed paths, sometimes \`Crawl-delay\`). Fetch it **once per host per day**, cache the parsed rules, and check every URL against them before fetching.

Both are small, highly reused, per-host lookups, so caching them in memory near the fetchers saves a network round trip on almost every page.`,
      diagram: {
        addNodes: [
          { id: 'dns', label: 'DNS Cache', kind: 'cache', x: 3, y: 0, note: 'Resolved host → IP, respecting TTLs.' },
          { id: 'robots', label: 'Robots Cache', kind: 'cache', x: 1, y: 0, note: 'Parsed robots.txt rules per host, refreshed daily.' },
        ],
        addEdges: [
          { from: 'fetcher', to: 'dns', label: 'resolve' },
          { from: 'fetcher', to: 'robots', label: 'allowed?' },
        ],
      },
    },
    {
      phase: 'deep-dive',
      title: 'Frontier: priority and politeness',
      prompt: 'The frontier must fetch important pages first, and never hit one host too often. How do you design it?',
      hints: ['Two concerns, so maybe two layers of queues.'],
      answer: `The classic design (from the Mercator crawler) has **two layers of queues**:

1. **Front queues = priority.** A prioritiser scores each URL (PageRank-like importance, how often it changes, freshness) and puts it in one of *k* priority queues. A selector pulls from higher-priority queues more often.
2. **Back queues = politeness.** Each back queue holds URLs for **one host only**. A **heap** keyed by "earliest time this host may be fetched again" picks the next host that is ready. After each fetch, that host's next time = now + delay (e.g. 1 s, or its \`Crawl-delay\`, or longer if it responds slowly).

Each fetcher worker takes from back queues, so **one host is never fetched by two workers at once**. Politeness is guaranteed by the structure, not by hoping.

The frontier is too big for memory: keep the queue heads in memory and spill the rest to disk.`,
      diagram: {
        updateNodes: [{ id: 'frontier', label: 'Frontier Queues', note: 'Front queues by priority, back queues one per host, plus a ready-time heap.' }],
      },
    },
    {
      phase: 'deep-dive',
      title: 'Duplicate content',
      prompt: 'Different URLs often serve the same page (mirrors, tracking parameters, http vs https). How do you avoid storing and indexing it twice?',
      answer: `- After fetching, compute a **content fingerprint**:
  - an exact hash (e.g. SHA-1 of normalised text) catches identical pages;
  - **SimHash / MinHash** catches **near-duplicates** (same article, different ads or timestamps).
- Look the fingerprint up in the **page metadata DB**. If it's already known, record this URL as an alias and **skip storing and parsing** it again.
- Normalising URLs (removing \`utm_*\` parameters, session IDs, default ports) avoids many duplicates before fetching.

Roughly a third of the web is duplicate content, so this saves a lot of storage and indexing work.`,
      diagram: {
        addNodes: [{ id: 'meta', label: 'Page Metadata', kind: 'db', x: 3, y: 2, note: 'Per-URL crawl state and content fingerprints.' }],
        addEdges: [{ from: 'parser', to: 'meta', label: 'fingerprint' }],
      },
    },
    {
      phase: 'deep-dive',
      title: 'Distributing the crawl',
      prompt: 'One machine cannot do 400 pages/s with politeness and dedup. How do you split the work across many crawler nodes?',
      answer: `**Partition by host:** \`node = hash(host) mod N\` (or **consistent hashing**, so adding a node moves only ~1/N of the hosts).

Why by host rather than by URL:
- All URLs of one host live on **one node**, so that node alone enforces politeness for it, with no coordination.
- DNS and robots caches for a host also stay on one node.

When a parser finds a link to a host owned by another node, it **forwards** the URL to that node (batched). The Bloom filter can be partitioned the same way, so dedup stays local too.

Each node runs the full loop (frontier, fetchers, parser). Scale by adding nodes; aim for **geographically close** nodes to the sites they crawl to cut latency.`,
      diagram: {
        updateNodes: [{ id: 'fetcher', label: 'Fetcher Fleet', note: 'Many nodes, each owning a slice of hosts via consistent hashing.' }],
      },
    },
    {
      phase: 'deep-dive',
      title: 'Traps and robustness',
      prompt: 'Some sites generate infinite URLs (calendars, session IDs, /a/a/a/a...). Others are slow or malicious. How do you protect the crawler?',
      answer: `**Crawler traps**
- Limit **URL length** (e.g. 2,000 chars) and **path depth**.
- Cap **pages per host** per crawl cycle; a site generating endless pages hits the cap.
- Detect repeating path segments and suspicious patterns (\`?session=\`, endless calendar dates).
- Maintain a manual **blocklist** for known traps and spam.

**Robustness**
- Timeouts for connect and read; a **max download size** (e.g. 10 MB).
- Tolerant HTML parsing; skip pages that fail to parse rather than crashing.
- Retries with backoff for 5xx errors, and back off from hosts that keep failing.
- **Checkpoint** the frontier to disk, so a crashed node restarts where it left off.`,
    },
    {
      phase: 'deep-dive',
      title: 'Freshness: recrawling',
      prompt: 'Pages change at very different rates. How do you decide when to recrawl each one?',
      answer: `- Track each page's **change rate**: on every recrawl, compare the content hash with the last one.
- Set **next_fetch** adaptively: a page that changed → recrawl sooner (halve the interval). Unchanged → wait longer (double it), within bounds (hours for news sites, months for static pages).
- Weight by **importance**: popular pages deserve fresher copies even if they change rarely.
- Use cheap checks where possible: **conditional GET** (\`If-Modified-Since\` / \`ETag\`) returns **304 Not Modified** without the body. Sitemaps also list last-modified dates.

A **recrawl scheduler** scans the metadata for URLs whose \`next_fetch\` has passed and feeds them back into the frontier with an appropriate priority.`,
      diagram: {
        addNodes: [{ id: 'scheduler', label: 'Recrawl Sched', kind: 'service', x: 0, y: 2, note: 'Re-queues pages whose next_fetch time has passed.' }],
        addEdges: [{ from: 'scheduler', to: 'frontier', label: 'due URLs' }],
      },
    },
    {
      phase: 'tradeoffs',
      title: 'Bottlenecks and trade-offs',
      prompt: 'Wrap up: what limits this design, and which trade-offs did you make?',
      answer: `**Limits**
- **Politeness caps throughput per host:** a big site can only be crawled so fast. Total speed comes from crawling **many hosts in parallel**.
- **The frontier** is the hardest component: it is huge, disk-backed, and must order work by both priority and host readiness.
- **JavaScript-heavy pages** need a headless browser to render, which is 10–100× more expensive. Run it as a separate, smaller pipeline for pages that need it.

**Trade-offs made**
- **Bloom filter for seen URLs:** small and fast, but ~1% of new URLs are skipped.
- **Partition by host:** politeness without coordination, but uneven load when some hosts are huge.
- **Near-duplicate detection:** saves storage and index quality, but costs CPU for fingerprints.
- **Adaptive recrawl:** fresher important pages, but less fresh long-tail pages.`,
    },
  ],
}
