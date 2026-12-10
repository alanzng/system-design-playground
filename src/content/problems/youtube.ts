import type { Problem } from '../types'

export const youtube: Problem = {
  id: 'youtube',
  title: 'Design YouTube',
  summary: 'Upload, transcode and stream video to hundreds of millions of viewers: resumable uploads, an encoding pipeline, adaptive bitrate and a CDN doing the heavy lifting.',
  difficulty: 'intermediate',
  tags: ['transcoding', 'CDN', 'object storage'],
  steps: [
    {
      phase: 'requirements',
      title: 'Functional requirements',
      prompt: 'What must the core product do? What will you leave out?',
      answer: `**Core**
- Creators **upload** videos (up to several GB).
- Viewers **watch** videos smoothly on phones, laptops and TVs, on fast and slow networks.
- Basic **metadata**: title, description, thumbnail, view count.

**Nice to have:** likes, comments, subscriptions.

**Out of scope:** recommendations, search ranking, ads, live streaming. Each is its own interview.`,
    },
    {
      phase: 'requirements',
      title: 'Non-functional requirements',
      prompt: 'Which qualities matter most for a video platform?',
      answer: `- **Smooth playback:** fast start (under ~2 s) and **no buffering**. This is what users notice.
- **Massively read-heavy:** a video is uploaded once and watched thousands or millions of times.
- **Durable uploads:** a creator's video must never be lost.
- **Highly available:** watching must keep working even if uploads or metadata are degraded.
- **Eventual consistency is fine:** a new video can take minutes to become watchable, and view counts can lag.
- **Cost:** storage and bandwidth dominate the bill, so design for them.`,
    },
    {
      phase: 'estimation',
      title: 'Storage and bandwidth',
      prompt: 'Assume 500 hours of video uploaded per minute and 500M daily viewers watching 60 minutes each. Estimate daily storage and peak egress bandwidth.',
      hints: ['Each video is stored in several resolutions, not just once.'],
      answer: `**Storage**
- 500 h/min × 1,440 min/day = **720k hours of video per day**.
- All renditions together (240p…4K) ≈ **~3 GB per hour** of video.
- 720k × 3 GB ≈ **~2 PB per day**, ~**800 PB per year** (plus the raw originals).

**Egress**
- 500M × 60 min = 30B viewing minutes/day ÷ 1,440 ≈ **~21M concurrent viewers** on average.
- At ~3 Mbps each ≈ **~60 Tbps**, ~**120 Tbps at peak**.

Takeaway: no data centre can serve 120 Tbps. **Video bytes must come from a CDN** close to viewers, and the core system only handles uploads and metadata.`,
    },
    {
      phase: 'api-data',
      title: 'API',
      prompt: 'Sketch the endpoints for uploading and for watching a video.',
      answer: `**Upload (resumable)**
\`\`\`
POST /videos                    { title, description, size }
  → { videoId, uploadUrl }        // pre-signed URL to object storage
PUT  <uploadUrl>?part=N           // send chunks; retry only failed parts
POST /videos/{id}/complete        // all parts uploaded
\`\`\`
The bytes go **straight to object storage**, not through the API servers.

**Watch**
\`\`\`
GET /videos/{id}
  → { title, ..., status: "ready", manifestUrl }
GET <manifestUrl>                 // HLS/DASH playlist, served by the CDN
GET <segmentUrl>                  // 2-6 s chunks of video, served by the CDN
\`\`\`
The API returns metadata. The player then streams from the CDN.`,
    },
    {
      phase: 'api-data',
      title: 'Data model',
      prompt: 'What do you store, and where? Separate the metadata from the video bytes.',
      answer: `**Metadata DB** (small rows, lots of reads)
\`\`\`
videos(video_id PK, owner_id, title, description,
       status: uploading | processing | ready | failed,
       duration, thumbnail_url, manifest_url, created_at)
users(user_id PK, name, ...)
\`\`\`
Shard by \`video_id\`. Read replicas and a cache take the read load.

**Object storage** (huge, cheap, durable)
- \`raw/{video_id}\`: the original upload.
- \`video/{video_id}/{rendition}/seg_00042.ts\`: encoded segments, plus the manifests and thumbnails.

**View counts** are kept out of the \`videos\` row. Millions of increments per second would hammer it, so they're aggregated separately (deep dive).`,
    },
    {
      phase: 'architecture',
      title: 'Upload path',
      prompt: 'Draw the simplest design that lets a creator upload a video and store its metadata.',
      answer: `1. The client asks the **API servers** to create the video. They write a \`videos\` row (status \`uploading\`) and return a **pre-signed upload URL**.
2. The client uploads the file in chunks **directly to object storage**, so the API servers never touch gigabytes of video.
3. The client calls \`complete\`, and the API marks the video \`processing\`.

The raw file isn't watchable yet: it's one huge file in whatever format the creator's camera produced.`,
      diagram: {
        addNodes: [
          { id: 'client', label: 'Clients', kind: 'client', x: 0, y: 1, note: 'Creator and viewer apps: web, mobile, TV.' },
          { id: 'api', label: 'API Servers', kind: 'service', x: 1, y: 2, note: 'Stateless: create videos, hand out upload URLs, serve metadata.' },
          { id: 'meta', label: 'Metadata DB', kind: 'db', x: 2, y: 2, note: 'Video rows and status, sharded by video_id.' },
          { id: 'raw', label: 'Raw Video Store', kind: 'storage', x: 0, y: 3, note: 'Object storage for original uploads.' },
        ],
        addEdges: [
          { from: 'client', to: 'api', label: 'create' },
          { from: 'api', to: 'meta' },
          { from: 'client', to: 'raw', label: 'upload' },
        ],
      },
    },
    {
      phase: 'architecture',
      title: 'Transcoding pipeline',
      prompt: 'The raw upload is one big file in an arbitrary format. How do you turn it into something every device can play?',
      answer: `When the upload completes, object storage emits an event onto a **queue**. **Transcoder workers** pick up jobs and:
- Convert to standard codecs (H.264, VP9/AV1).
- Encode several **renditions**: 240p, 480p, 720p, 1080p, 4K.
- Cut each rendition into **short segments** (2-6 s) and write a **manifest** listing them.
- Generate thumbnails.

Output goes to a **segment store** (object storage), and the worker marks the video \`ready\` in the metadata DB.

The queue decouples uploads from encoding: a burst of uploads just makes the queue longer, and you add workers to catch up.`,
      diagram: {
        addNodes: [
          { id: 'queue', label: 'Transcode Queue', kind: 'queue', x: 2, y: 3, note: 'One job per uploaded video; absorbs bursts.' },
          { id: 'workers', label: 'Transcoders', kind: 'service', x: 3, y: 3, note: 'Encode renditions, segment, write manifests and thumbnails.' },
          { id: 'segments', label: 'Segment Store', kind: 'storage', x: 3, y: 0, note: 'Object storage for encoded segments and manifests.' },
        ],
        addEdges: [
          { from: 'raw', to: 'queue', label: 'upload done' },
          { from: 'queue', to: 'workers' },
          { from: 'workers', to: 'segments', label: 'segments' },
          { from: 'workers', to: 'meta', label: 'ready' },
        ],
      },
    },
    {
      phase: 'architecture',
      title: 'Streaming through a CDN',
      prompt: 'Now 21M people are watching at once. Where do the video bytes come from?',
      answer: `From a **CDN**: thousands of edge servers inside ISPs and close to viewers.

1. The player gets metadata (and the manifest URL) from the API.
2. It requests the manifest and segments from the **nearest CDN edge**.
3. On a cache miss, the edge fetches the segment from the **segment store** (the origin) once, then serves every nearby viewer from its cache.

Popular videos are served almost entirely from edges, so the origin sees a tiny fraction of the 120 Tbps. The API servers only handle small metadata requests.`,
      diagram: {
        addNodes: [{ id: 'cdn', label: 'CDN', kind: 'cdn', x: 1, y: 0, note: 'Edge caches near viewers serve manifests and segments.' }],
        addEdges: [
          { from: 'client', to: 'cdn', label: 'segments' },
          { from: 'cdn', to: 'segments', label: 'on miss' },
        ],
      },
    },
    {
      phase: 'deep-dive',
      title: 'Adaptive bitrate streaming',
      prompt: 'A viewer on a train goes from 4G to a weak signal. How does playback keep going without buffering?',
      hints: ['Why are videos cut into short segments in several resolutions?'],
      answer: `**Adaptive bitrate (ABR)** with **HLS or DASH**:
- Each rendition is cut into segments of the **same length** that line up in time.
- A **master manifest** lists the renditions and their bitrates. Each rendition has its own segment list.
- The player measures download speed and buffer level, and **picks the rendition for the next segment**. When the signal drops, the next segment is 360p instead of 1080p. Quality dips, but playback doesn't stop.

**Fast start:** begin with a low rendition so the first frame appears quickly, then step up.

**Segment length trade-off:** short segments (2 s) adapt faster and start faster; long segments (6-10 s) mean fewer requests and better compression.`,
    },
    {
      phase: 'deep-dive',
      title: 'Parallel transcoding',
      prompt: 'Encoding a 2-hour 4K video on one machine takes hours. How do you make a video watchable within minutes?',
      answer: `**Split, encode in parallel, stitch:**
1. Split the raw file into chunks at keyframes (e.g. every 10 s).
2. Fan out one task per **chunk × rendition** to many workers.
3. When all tasks finish, write the manifests and mark the video ready.

This is a small **DAG** of tasks (split → encode → thumbnails → manifest). A workflow engine tracks it, retries failed tasks, and makes each task **idempotent** (same input, same output path), so a retry never corrupts anything.

**Prioritise:** encode 360p/720p first and publish; add 1080p/4K and better codecs (AV1) later, or only for videos that turn out to be popular.`,
    },
    {
      phase: 'deep-dive',
      title: 'CDN and storage costs',
      prompt: 'Most videos get a handful of views; a few get billions. How should caching and storage treat them differently?',
      answer: `Views follow a **long tail**:
- **Popular videos:** cached on edges everywhere. You can **pre-push** a new video from a big creator to edges before views arrive.
- **Long-tail videos:** not worth caching at every edge. Serve them from a few **regional caches** or the origin. A slower first byte is acceptable.

**Storage tiers:** keep segments for old, rarely watched videos in **cheaper, colder storage**. For very unpopular videos, drop the rarely used renditions (4K) and keep only a couple.

**Placement deals:** large platforms put cache servers **inside ISPs' networks**, saving transit costs for both sides.`,
    },
    {
      phase: 'deep-dive',
      title: 'Metadata and view counts at scale',
      prompt: 'Every page load reads video metadata, and every view increments a counter. How do you handle both?',
      answer: `**Metadata reads:** a **cache** (Redis/Memcached) in front of the metadata DB, keyed by \`video_id\`. Video metadata rarely changes, so the hit rate is very high. Add DB read replicas behind it.

**View counts:** don't \`UPDATE videos SET views = views + 1\` on every view, since a viral video would put a single hot row under millions of writes/s.
- Clients send **view events** to a log (Kafka).
- A stream job **aggregates** counts per video every few seconds and writes totals to a counter store.
- The displayed count is **eventually consistent** (it may lag by seconds), and the events can be checked for fraud before they count.`,
      diagram: {
        addNodes: [{ id: 'cache', label: 'Metadata Cache', kind: 'cache', x: 2, y: 1, note: 'Hot video metadata; very high hit rate.' }],
        addEdges: [{ from: 'api', to: 'cache', label: 'read first' }],
      },
    },
    {
      phase: 'deep-dive',
      title: 'Reliable uploads',
      prompt: 'A creator uploads a 5 GB file over flaky hotel Wi-Fi. How do you make sure it arrives, and arrives once?',
      answer: `- **Chunked, resumable upload:** the file is sent in parts (e.g. 8-16 MB). If the connection drops, the client asks which parts arrived and resumes from there, instead of starting over.
- **Checksums** per part catch corruption; the server verifies the whole file on \`complete\`.
- **Idempotent \`complete\`:** calling it twice doesn't enqueue two transcode jobs (use the \`video_id\` as the job key).
- **Clean-up:** a background job deletes abandoned partial uploads after a few days.
- **Checks before publishing:** content moderation and copyright matching run as more steps in the processing pipeline.`,
    },
    {
      phase: 'tradeoffs',
      title: 'Bottlenecks and trade-offs',
      prompt: 'Wrap up: what are the main bottlenecks, and which trade-offs did you make?',
      answer: `**Bottlenecks**
- **Egress bandwidth:** handled by the CDN. The origin and API never see most bytes.
- **Transcoding compute:** handled by parallel chunk encoding and a queue that absorbs bursts.
- **Storage growth:** ~2 PB/day. Tiering and dropping unused renditions control the cost.
- **Hot rows:** view counts are aggregated from a stream, not written per view.

**Trade-offs made**
- **Upload is asynchronous:** a video takes minutes to become watchable, in exchange for a robust pipeline.
- **Many renditions:** more storage and encoding, but smooth playback on any network.
- **Long-tail videos aren't cached at the edge:** cheaper, but their first seconds load slower.
- **Eventually consistent counts and metadata:** much cheaper to serve, slightly stale.`,
    },
  ],
}
