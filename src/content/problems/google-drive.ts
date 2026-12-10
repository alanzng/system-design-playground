import type { Problem } from '../types'

export const googleDrive: Problem = {
  id: 'google-drive',
  title: 'Design Google Drive',
  summary: 'Store files in the cloud and keep them in sync across every device: block-level uploads, dedup, change notifications, conflict handling and never losing a byte.',
  difficulty: 'advanced',
  tags: ['file sync', 'chunking', 'conflicts'],
  steps: [
    {
      phase: 'requirements',
      title: 'Functional requirements',
      prompt: 'What must the product do? What will you leave out?',
      answer: `**Core**
- **Upload and download** files of any size, organised in folders.
- **Sync:** a change on one device (laptop, phone, web) shows up on the user's other devices.
- **Share** files and folders with other people (view or edit).
- **Version history:** see and restore earlier versions.

**Out of scope:** real-time collaborative editing (that's Google Docs, a different design), full-text search inside files, previews.`,
    },
    {
      phase: 'requirements',
      title: 'Non-functional requirements',
      prompt: 'What qualities matter most when people trust you with their files?',
      answer: `- **Durability above all:** never lose or corrupt a file. Aim for 11 nines (99.999999999%).
- **Correct sync:** never silently overwrite someone's change. Conflicts must be detected.
- **Efficient:** changing one line of a 2 GB file must not re-upload 2 GB.
- **Large files:** tens of GB, over unreliable connections.
- **Available:** reads and uploads keep working through machine and zone failures.
- **Sync latency:** seconds is fine; it doesn't need to be instant.`,
    },
    {
      phase: 'estimation',
      title: 'Users, storage and traffic',
      prompt: 'Assume 500M users with 10 GB stored each, and 100M daily active users uploading 2 files a day (1 MB average). Estimate storage and upload rate.',
      answer: `**Storage**
- 500M × 10 GB = **5 EB** of logical data.
- Dedup (shared files, unchanged blocks between versions) cuts this noticeably, and replication or erasure coding adds overhead back. Plan for **several exabytes** of physical storage.

**Uploads**
- 100M × 2 = 200M uploads/day ÷ 86,400 ≈ **~2.3k uploads/s**, ~**5k/s at peak**.
- 2.3k/s × 1 MB ≈ **~2.3 GB/s** of ingress.

**Metadata:** every file, folder, version and share is a row. That's **hundreds of billions of rows**, read on every sync and folder listing. Metadata is the hard scaling problem; bytes are "just" storage.`,
    },
    {
      phase: 'api-data',
      title: 'API',
      prompt: 'Sketch the endpoints for upload, download and sync.',
      answer: `**Upload (block based)**
\`\`\`
POST /blocks/check   { hashes: [...] }       → which blocks are missing
PUT  /blocks/{hash}  <bytes>                  // only the missing ones
POST /files/commit   { fileId, parentId, name,
                       baseVersion, blocks: [hash...] }
  → { version } | 409 conflict
\`\`\`

**Download**
\`\`\`
GET /files/{id}          → { version, blocks: [hash...] }
GET /blocks/{hash}       → bytes (cacheable forever: content never changes)
\`\`\`

**Sync**
\`\`\`
GET /changes?cursor=c123 → [ changed files ], nextCursor
\`\`\`
A device keeps a **cursor** and asks for everything that changed since then.`,
    },
    {
      phase: 'api-data',
      title: 'Data model',
      prompt: 'How do you model files, versions and the bytes themselves?',
      hints: ['What if a file were described as a list of content hashes?'],
      answer: `Split **metadata** from **content**. A file version is just an ordered **list of block hashes**.

**Metadata DB** (strongly consistent)
\`\`\`
files(file_id PK, namespace_id, parent_id, name,
      is_folder, latest_version, deleted)
versions(file_id, version, block_hashes[], size,
         modified_by, created_at)          PK (file_id, version)
changes(namespace_id, seq, file_id, version)  // per-namespace change log
acl(namespace_id, user_id, role)
\`\`\`
A **namespace** is a user's drive or a shared folder.

**Block store** (object storage)
- \`blocks/{sha256}\`: ~4 MB pieces, **content-addressed**. Identical content is stored once, and a block never changes once written.`,
    },
    {
      phase: 'architecture',
      title: 'Simplest version',
      prompt: 'Draw the simplest design that can upload and download a whole file.',
      answer: `- **API servers** handle requests.
- File metadata (name, folder, version) goes to the **metadata DB**.
- The file's bytes go to **object storage**.

Uploading a whole file each time works for small files, but breaks down quickly:
- A dropped connection at 90% of a 5 GB upload means starting again.
- Changing one byte re-uploads the whole file.
- The same file shared in 1,000 drives is stored 1,000 times.`,
      diagram: {
        addNodes: [
          { id: 'client', label: 'Clients', kind: 'client', x: 0, y: 1, note: 'Desktop sync app, mobile, web.' },
          { id: 'api', label: 'API Servers', kind: 'service', x: 1, y: 1, note: 'Stateless: auth, metadata reads and commits.' },
          { id: 'meta', label: 'Metadata DB', kind: 'db', x: 2, y: 1, note: 'Files, folders, versions, sharing.' },
          { id: 'store', label: 'File Storage', kind: 'storage', x: 2, y: 3, note: 'Object storage for file contents.' },
        ],
        addEdges: [
          { from: 'client', to: 'api', label: 'upload' },
          { from: 'api', to: 'meta' },
          { from: 'api', to: 'store' },
        ],
      },
    },
    {
      phase: 'architecture',
      title: 'Blocks and a block service',
      prompt: 'How do you make uploads resumable, avoid re-uploading unchanged data, and store shared files once?',
      answer: `**Split files into blocks** on the client (~4 MB each), and name each block by the **hash of its content**.

Upload becomes:
1. The client hashes the blocks and asks which ones the server is **missing**.
2. It uploads only those to the **block service**, which writes them to the **block store**.
3. It **commits** the new version (the list of hashes) to the API.

What that buys:
- **Resumable:** a failed upload resumes at the next missing block.
- **Delta sync:** editing a file changes a few blocks, and only those are sent.
- **Dedup:** a block that already exists (in any version, any user's file) is never stored twice.

Downloads work the same way in reverse: fetch the block list, then download only the blocks the device doesn't already have.`,
      diagram: {
        removeEdges: ['api->store', 'client->api'],
        updateNodes: [{ id: 'store', label: 'Block Store', note: 'Content-addressed ~4 MB blocks, stored once each.' }],
        addNodes: [{ id: 'blocks', label: 'Block Service', kind: 'service', x: 1, y: 3, note: 'Checks which blocks exist; uploads and downloads blocks.' }],
        addEdges: [
          { from: 'client', to: 'api', label: 'commit' },
          { from: 'client', to: 'blocks', label: 'missing blocks' },
          { from: 'blocks', to: 'store' },
        ],
      },
    },
    {
      phase: 'architecture',
      title: 'Sync notifications',
      prompt: 'You save a file on your laptop. How does your phone find out, without polling the server every second?',
      answer: `1. A successful commit appends an entry to the namespace's **change log** (\`namespace_id, seq\`).
2. The **notification service** tracks which devices are watching which namespaces. Each device holds a **long-poll or WebSocket** connection to it.
3. When a namespace changes, the service tells its watchers: "something changed". The message carries **no data**.
4. Each device calls \`GET /changes?cursor=…\`, gets the new versions, and downloads only the blocks it lacks.

Keeping notifications as plain "wake up" signals means a lost notification is harmless: the device catches up from its cursor next time. Devices that were offline do the same when they reconnect.`,
      diagram: {
        addNodes: [
          { id: 'changes', label: 'Change Log', kind: 'queue', x: 2, y: 0, note: 'Ordered changes per namespace (seq numbers).' },
          { id: 'notify', label: 'Notification Svc', kind: 'service', x: 1, y: 0, note: 'Holds long-poll / WebSocket connections; sends wake-ups.' },
        ],
        addEdges: [
          { from: 'api', to: 'changes', label: 'committed' },
          { from: 'changes', to: 'notify' },
          { from: 'client', to: 'notify', label: 'long poll' },
        ],
      },
    },
    {
      phase: 'deep-dive',
      title: 'Smarter chunking',
      prompt: 'With fixed 4 MB blocks, inserting one byte at the start of a file changes every block. How do you avoid that?',
      hints: ['What if block boundaries depended on the content instead of the position?'],
      answer: `Fixed-size blocks shift when you insert data, so every block after the insert gets a new hash.

**Content-defined chunking** fixes this:
- Slide a **rolling hash** (e.g. Rabin fingerprint) over the bytes.
- Cut a block boundary wherever the hash matches a pattern (e.g. its low 22 bits are zero). That gives blocks of ~4 MB on average, with min/max limits.
- Boundaries depend on **nearby content**, so after an insert they quickly line up again. Only the blocks around the edit change.

**Block size trade-off:** smaller blocks find more duplication and send less after a small edit, but mean more hashes, more metadata rows and more requests.`,
    },
    {
      phase: 'deep-dive',
      title: 'Conflicts',
      prompt: 'You edit a file offline on your laptop while a colleague edits it on theirs. Both reconnect. What happens?',
      answer: `**Optimistic concurrency on commit:** every commit says which version it was based on (\`baseVersion\`).
- If \`baseVersion\` is still the latest, the commit succeeds and becomes version N+1.
- If someone else committed first, the server returns **409 conflict**.

On conflict, the client **doesn't overwrite**. It saves its edit as a **conflicted copy** ("report (Alice's conflicted copy).docx") next to the winning version and lets people merge by hand. Nothing is lost.

Automatic merging only works for formats the system understands. That's why real-time co-editing (Docs) uses a different design (operational transforms or CRDTs), not file sync.

The check must be **atomic**: compare \`latest_version\` and write the new version in one transaction (or a conditional update).`,
    },
    {
      phase: 'deep-dive',
      title: 'Scaling metadata',
      prompt: 'Hundreds of billions of rows, read on every folder listing and sync. How do you scale the metadata DB while keeping commits strongly consistent?',
      answer: `- **Shard by \`namespace_id\`:** one user's drive (or one shared folder) lives on one shard. Listings, commits and the change log for a namespace stay on a single shard, so transactions remain simple.
- Use a database with transactions per shard (sharded MySQL/Postgres, or Spanner-style), replicated across zones.
- **Cache** folder listings and file metadata for reads, and invalidate the cache when a commit lands.
- **Huge namespaces** (a company-wide shared drive) can be split further by folder subtree.

Blocks need no such care: they're immutable and content-addressed, so they're trivial to cache and replicate.`,
      diagram: {
        addNodes: [{ id: 'cache', label: 'Metadata Cache', kind: 'cache', x: 2, y: 2, note: 'Folder listings and file metadata; invalidated on commit.' }],
        addEdges: [{ from: 'api', to: 'cache', label: 'read first' }],
      },
    },
    {
      phase: 'deep-dive',
      title: 'Durability and storage cost',
      prompt: 'How do you make sure a block is never lost, without storing three full copies of exabytes of data?',
      answer: `**Durability**
- A commit only succeeds after its blocks are **durably written**. The metadata never points at a block that doesn't exist.
- **Checksums** on every block (its hash is its name), verified on read and by background **scrubbing**, catch silent corruption, which is then repaired from redundancy.
- Spread redundancy across **zones** (or regions), so losing a data centre loses nothing.

**Cost**
- **Erasure coding** (e.g. 10 data + 4 parity pieces) survives any 4 failures for **1.4×** storage instead of 3× for three replicas.
- Move blocks that only old versions use to **cold storage**.
- **Garbage collection:** a block is deleted only when no version references it (reference counts, or periodic mark-and-sweep). Be conservative: a wrongly deleted block is lost data.`,
      diagram: {
        addNodes: [{ id: 'cold', label: 'Cold Storage', kind: 'storage', x: 2, y: 4, note: 'Cheaper tier for blocks only old versions use.' }],
        addEdges: [{ from: 'store', to: 'cold', label: 'old versions' }],
      },
    },
    {
      phase: 'deep-dive',
      title: 'Sharing and permissions',
      prompt: 'You share a folder with a teammate. How does it appear in their drive, and how are permissions checked?',
      answer: `- A shared folder is its **own namespace**. Sharing adds an **ACL** row (\`namespace_id, user_id, role\`) and mounts that namespace in the teammate's drive.
- Their devices now watch that namespace too, so they get its changes through the same change log and notifications.
- **Every request is checked** against the ACL: listing, commit, and especially **block downloads**. Knowing a block hash must not be enough to read it. Check that the block belongs to a file you can see, or hand out short-lived signed URLs.
- **Link sharing:** an unguessable token that maps to a namespace and a role, revocable at any time.
- Revoking access removes the ACL row. Devices stop receiving changes (copies already synced stay on them).`,
    },
    {
      phase: 'tradeoffs',
      title: 'Bottlenecks and trade-offs',
      prompt: 'Wrap up: what are the bottlenecks, and which trade-offs did you make?',
      answer: `**Bottlenecks**
- **Metadata:** the hardest part to scale. Sharding by namespace plus caching handles it.
- **Notification fan-out** to many devices on popular shared folders. Wake-ups are tiny, and devices pull changes.
- **Storage cost** at exabyte scale. Dedup, erasure coding and cold tiers control it.

**Trade-offs made**
- **Block-level storage:** delta sync, resumable uploads and dedup, at the cost of more metadata and more complex clients.
- **Conflicted copies instead of merging:** never loses data, but people sometimes merge by hand.
- **Strong consistency for metadata, immutable blocks:** commits are safe and blocks are easy to cache, but cross-namespace operations (moving between shared folders) need extra care.
- **Notify then pull:** simple and robust to lost messages, but each change costs an extra request.`,
    },
  ],
}
