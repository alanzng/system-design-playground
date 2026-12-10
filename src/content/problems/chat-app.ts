import type { Problem } from '../types'

export const chatApp: Problem = {
  id: 'chat-app',
  title: 'Design a Chat App',
  summary: 'WhatsApp-style 1:1 and small-group messaging: real-time delivery, offline users, read receipts, presence and media.',
  difficulty: 'intermediate',
  tags: ['WebSockets', 'messaging', 'presence'],
  steps: [
    {
      phase: 'requirements',
      title: 'Functional requirements',
      prompt: 'What features does the chat app need? Agree on scope before designing.',
      hints: ['Think about what happens when the recipient is offline.', 'Which small status indicators do chat apps show?'],
      answer: `**Core**
- 1:1 messaging in real time.
- Group chats (small, e.g. up to 256 members).
- Offline delivery: messages arrive when the user reconnects, plus a push notification.
- Delivery status: **sent ✓, delivered ✓✓, read** (blue ticks).
- Online / last-seen presence.
- Send images and video.

**Out of scope:** voice/video calls, end-to-end encryption details (mention them, don't design them), message search.`,
    },
    {
      phase: 'requirements',
      title: 'Non-functional requirements',
      prompt: 'Which qualities matter most for a chat system?',
      answer: `- **Low latency:** delivery in < 200 ms when both users are online.
- **No message loss:** once the sender sees ✓, the message is durable.
- **Ordering:** messages in a conversation appear in the same order for everyone.
- **High availability:** chat is real-time, so users notice outages instantly.
- **Scale:** hundreds of millions of **long-lived connections**, which is the unusual part of this problem.`,
    },
    {
      phase: 'estimation',
      title: 'Traffic and connections',
      prompt: 'Assume 500M daily active users sending 40 messages a day each. Estimate messages/sec and concurrent connections.',
      answer: `**Messages:** 500M × 40 = **20B/day** → 20B / 100k s ≈ **200k msgs/s** average, ~**500k/s peak**.

**Connections:** suppose 20% of DAU are online at peak → **~100M concurrent WebSocket connections**.
A tuned server holds ~**100k connections** (memory per socket, not CPU, is the limit) → **~1,000+ gateway servers**, plus headroom.

Takeaway: the hard parts are **connection management** and **routing a message to whichever server holds the recipient**.`,
    },
    {
      phase: 'estimation',
      title: 'Storage',
      prompt: 'How much message storage per day? Does the server keep messages forever?',
      answer: `Avg message ≈ **100 bytes** of text + metadata.
20B × 100 B = **2 TB/day** → ~**730 TB/year** if kept forever.

Two product choices change this a lot:
- **WhatsApp-style:** the server deletes a message once it's delivered to all devices. Storage then holds only undelivered messages, which is tiny.
- **Slack/Messenger-style:** history is kept and synced across devices, which needs petabytes and a store built for heavy writes.

We'll **keep history** (the harder case). Media is stored separately in object storage.`,
    },
    {
      phase: 'api-data',
      title: 'Connection protocol and API',
      prompt: 'HTTP polling, long polling or WebSockets? Sketch the messages the client and server exchange.',
      answer: `**WebSockets.** It's a persistent, bidirectional connection, so the server can push instantly. Polling wastes requests and adds latency.

\`\`\`
client → server
  send   { clientMsgId, conversationId, body }
  ack    { messageId, status: delivered | read }

server → client
  sent    { clientMsgId, messageId, ts }      // ✓
  message { messageId, conversationId, from, body, ts }
  status  { messageId, status }               // ✓✓ / read
\`\`\`
\`clientMsgId\` makes retries **idempotent**: if the client resends after a dropped connection, the server de-duplicates it.

Plain REST covers the rest: login, fetch history (\`GET /conversations/{id}/messages?before=…\`), media upload.`,
    },
    {
      phase: 'api-data',
      title: 'Data model',
      prompt: 'How do you store messages so that "load the latest 50 messages of this conversation" is fast?',
      answer: `\`\`\`
messages
  (conversation_id, bucket)   (partition key; bucket = e.g. month)
  message_id                  (clustering key, time-sortable, DESC)
  sender_id, body, media_url, created_at

conversations / group_members
  conversation_id, user_id, last_read_message_id
\`\`\`
- Partitioning by **conversation** keeps a chat's messages together. "Latest 50" becomes one sequential read.
- The **time bucket** keeps partition size bounded. Without it, a years-old busy chat grows one partition forever, which is a known Cassandra anti-pattern. Reading older history walks back through buckets.
- It's write-heavy and append-only with simple access patterns, so use a **wide-column store** (Cassandra / HBase / ScyllaDB).
- \`last_read_message_id\` per member powers read receipts and unread counts cheaply.`,
    },
    {
      phase: 'architecture',
      title: 'One chat server',
      prompt: 'Draw the simplest design where two online users can chat.',
      answer: `Both clients open a WebSocket to the same **chat server**. On \`send\`, the server writes the message to the store, acks the sender (✓), and pushes it down the recipient's socket.

This works only while **both users are on the same server**. With 1,000+ servers, how does a server find the recipient's connection?`,
      diagram: {
        addNodes: [
          { id: 'client', label: 'Clients', kind: 'client', x: 0, y: 1, note: 'Phones/desktops holding a WebSocket open.' },
          { id: 'gateway', label: 'Chat Server', kind: 'service', x: 2, y: 1, note: 'Holds WebSockets; stores and forwards messages.' },
          { id: 'store', label: 'Message Store', kind: 'db', x: 4, y: 1, note: 'Wide-column store partitioned by conversation.' },
        ],
        addEdges: [
          { from: 'client', to: 'gateway', label: 'WebSocket' },
          { from: 'gateway', to: 'store', label: 'persist' },
        ],
      },
    },
    {
      phase: 'architecture',
      title: 'Many gateways and message routing',
      prompt: 'Users are spread across 1,000+ connection servers. How does a message from user A reach user B?',
      hints: ['Something must remember which server each user is connected to.'],
      answer: `Split the work in two:
- **WebSocket gateways** only hold connections. They're stateless apart from the sockets.
- A **chat service** handles the logic: persist, assign the ID, route.

A **connection registry** (Redis: \`user_id → gateway_id\`) is updated on connect and disconnect.

**Flow:** A's gateway → chat service → **persist → ack A with ✓** → look up B in the registry → send to B's gateway over an internal channel (RPC or pub/sub) → push to B. The ✓ means "stored", so it never waits on B.

The LB uses **sticky, long-lived connections**. Spread users with least-connections, and drain gateways gracefully during deploys so millions don't reconnect at once.`,
      diagram: {
        removeEdges: ['client->gateway', 'gateway->store'],
        updateNodes: [{ id: 'gateway', label: 'WS Gateways' }],
        addNodes: [
          { id: 'lb', label: 'Load Balancer', kind: 'lb', x: 1, y: 1, note: 'Spreads long-lived WebSocket connections across gateways.' },
          { id: 'chat', label: 'Chat Service', kind: 'service', x: 3, y: 1, note: 'Persists messages, assigns IDs, routes to the recipient’s gateway.' },
          { id: 'registry', label: 'Conn Registry', kind: 'cache', x: 3, y: 0, note: 'Redis map of user → gateway currently holding their socket.' },
        ],
        addEdges: [
          { from: 'client', to: 'lb', label: 'WebSocket' },
          { from: 'lb', to: 'gateway' },
          { from: 'gateway', to: 'chat' },
          { from: 'chat', to: 'registry', label: 'lookup' },
          { from: 'chat', to: 'store', label: 'persist' },
        ],
      },
    },
    {
      phase: 'architecture',
      title: 'Offline users',
      prompt: 'The registry says B is offline. What happens to the message, and how does B find out about it?',
      answer: `1. The message is **already persisted**, so nothing is lost.
2. The chat service enqueues a **delivery job**. A **push notifier** sends a notification through **APNs / FCM**.
3. When B reconnects, the client **syncs**: "give me everything after my last-received \`message_id\`" for each conversation. The same mechanism covers missed messages after a flaky network drop.

The queue absorbs bursts and retries push failures without blocking the chat path.`,
      diagram: {
        addNodes: [
          { id: 'queue', label: 'Delivery Queue', kind: 'queue', x: 3, y: 2, note: 'Buffers notifications for offline recipients; retries on failure.' },
          { id: 'notifier', label: 'Push Notifier', kind: 'service', x: 4, y: 2, note: 'Formats and sends push notifications.' },
          { id: 'apns', label: 'APNs / FCM', kind: 'external', x: 4, y: 3, note: 'Apple/Google push services wake the device.' },
        ],
        addEdges: [
          { from: 'chat', to: 'queue', label: 'offline' },
          { from: 'queue', to: 'notifier' },
          { from: 'notifier', to: 'apns' },
        ],
      },
    },
    {
      phase: 'deep-dive',
      title: 'Message IDs and ordering',
      prompt: 'Two users send at the same moment from different gateways. How do you guarantee one consistent order?',
      hints: ['Wall clocks on different machines disagree.', 'Do you need a global order, or just per conversation?'],
      answer: `You only need **order per conversation**, not a global order.

- Route every message for a conversation through **one owner** (hash \`conversation_id\` to a chat-service partition) and give it a **per-conversation sequence number**, or
- use a **Snowflake-style ID** (timestamp + machine + sequence). It's roughly time-ordered, which is enough for most chats.

Clients sort by the **server-assigned ID**, never by their own clock. The sender shows the message optimistically, then reorders when the \`sent\` ack carries the real ID.

**Exactly-once feel:** delivery is at-least-once (retries), and clients de-duplicate by \`messageId\` / \`clientMsgId\`.`,
    },
    {
      phase: 'deep-dive',
      title: 'Sent, delivered, read receipts',
      prompt: 'How do the ✓ / ✓✓ / read ticks work, and how do you keep them cheap at 200k msgs/s?',
      answer: `- **✓ sent:** the chat service has persisted the message and acks the sender.
- **✓✓ delivered:** the recipient's device acks receipt. The server forwards a \`status\` event to the sender.
- **Read:** the client sends \`read\` for the **latest** message it has displayed.

**Keep it cheap:** don't store a status row per message. Store **one watermark per member per conversation** (\`last_delivered_id\`, \`last_read_id\`). Everything at or below the watermark counts as delivered/read. Batch the acks, too, because one "read up to X" covers 50 messages.

In groups, show "read by 3 of 12" by comparing each member's watermark.`,
    },
    {
      phase: 'deep-dive',
      title: 'Presence (online / last seen)',
      prompt: 'How do you show "online" or "last seen 5 min ago" without overloading the system?',
      answer: `- Clients send a **heartbeat** every ~30 s over the existing socket. The **presence service** stores \`user → last_seen\` in Redis with a TTL. No heartbeat for ~60 s means offline.
- **Don't broadcast every change to every contact.** That fans out N² updates. Instead:
  - publish presence only to users who **currently have that chat open** (subscribe on open, unsubscribe on close), and
  - **debounce** flapping, e.g. a phone switching networks.

Presence is **best-effort**. Being slightly stale is fine, so it never blocks message delivery.`,
      diagram: {
        addNodes: [{ id: 'presence', label: 'Presence Svc', kind: 'cache', x: 2, y: 0, note: 'Tracks heartbeats → online / last seen (Redis with TTL).' }],
        addEdges: [{ from: 'gateway', to: 'presence', label: 'heartbeat' }],
      },
    },
    {
      phase: 'deep-dive',
      title: 'Group chats',
      prompt: 'A message is sent to a 200-member group. How is it delivered? Fan out on write or on read?',
      answer: `For **small groups (≤ a few hundred)**: **fan-out on write**.
1. Store the message **once** in the group's conversation partition.
2. The **group service** returns the member list (cached).
3. For each member: online → route to their gateway; offline → delivery queue / push.

The message is stored once and **delivered** N times. You never copy the message body per member.

For **very large groups / channels** (10k+), switch to **fan-out on read**: members pull new messages when they open the channel, and the system skips push for most of them. That's why big broadcast channels behave differently.`,
      diagram: {
        addNodes: [{ id: 'groups', label: 'Group Service', kind: 'service', x: 4, y: 0, note: 'Owns membership; returns the member list to fan out to.' }],
        addEdges: [{ from: 'chat', to: 'groups', label: 'members' }],
      },
    },
    {
      phase: 'deep-dive',
      title: 'Images and video',
      prompt: 'Sending a 20 MB video through the WebSocket and chat service is a bad idea. What instead?',
      answer: `Send media **out-of-band**:
1. The client asks the **media service** for an upload URL (a pre-signed object storage URL).
2. The client uploads **directly to object storage**, bypassing chat servers. Thumbnails/transcodes are made asynchronously.
3. The client sends a normal chat message containing the \`media_url\`.
4. Recipients download through a **CDN**, which is fast and cheap for repeat views in groups.

The chat path stays small and fast, and storage scales independently. (With end-to-end encryption, the client encrypts the file first and sends the key inside the message.)`,
      diagram: {
        addNodes: [
          { id: 'media', label: 'Media Service', kind: 'service', x: 1, y: 2, note: 'Issues pre-signed upload URLs; triggers thumbnails/transcoding.' },
          { id: 'storage', label: 'Object Storage', kind: 'storage', x: 1, y: 3, note: 'S3-style blob store for images and video.' },
          { id: 'cdn', label: 'CDN', kind: 'cdn', x: 0, y: 3, note: 'Serves media close to users.' },
        ],
        addEdges: [
          { from: 'lb', to: 'media', label: 'upload URL' },
          { from: 'media', to: 'storage' },
          { from: 'cdn', to: 'storage', label: 'origin' },
          { from: 'client', to: 'cdn', label: 'download' },
        ],
      },
    },
    {
      phase: 'tradeoffs',
      title: 'Bottlenecks and trade-offs',
      prompt: 'Wrap up: what are the main risks at this scale, and which trade-offs did you make?',
      answer: `**Risks**
- **Reconnect storms:** a gateway deploy or crash drops ~100k sockets at once. Use jittered exponential backoff on clients and drain gateways gradually.
- **Connection registry:** it's on every message's path, so shard and replicate it. If it's stale, the message falls back to the offline path and sync fixes it.
- **Hot conversations:** a very busy group concentrates writes on one partition (time buckets bound its *size*, not its *heat*). Use per-conversation rate limits, serve recent messages from a cache, and for huge groups switch to the channel model (fan-out on read).

**Trade-offs made**
- **WebSockets:** low latency, at the cost of stateful servers and harder load balancing.
- **Per-conversation ordering only:** much simpler than global order, and enough for users.
- **At-least-once delivery + client de-dup:** no loss, at the cost of idempotency logic.
- **Fan-out on write for small groups:** fast delivery, but costs N deliveries per message. Large channels switch to fan-out on read.
- **Presence is best-effort:** cheap, at the cost of being occasionally stale.`,
    },
  ],
}
