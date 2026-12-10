import type { Problem } from '../types'

export const notificationSystem: Problem = {
  id: 'notification-system',
  title: 'Design a Notification System',
  summary: 'Send push, SMS and email notifications for many services: reliably, without duplicates, respecting user preferences and provider limits.',
  difficulty: 'intermediate',
  tags: ['queues', 'retries', 'idempotency'],
  steps: [
    {
      phase: 'requirements',
      title: 'Functional requirements',
      prompt: 'What kinds of notifications are sent, who triggers them, and what control do users have?',
      hints: ['Which channels?', 'Is an OTP code the same as a marketing email?'],
      answer: `**Core**
- Channels: **mobile push** (iOS/Android), **SMS**, **email**.
- Triggered by **other services** through an API (order shipped, login code, new message) and by **scheduled campaigns** (weekly digest, promotions).
- **Templates** with per-user data and language.
- **User preferences:** opt out per channel and per category (e.g. no marketing SMS), plus quiet hours.
- **Delivery tracking:** sent, delivered, opened/clicked where the channel supports it.

**Out of scope:** in-app notification inbox UI, building our own SMS/email delivery (we use third-party providers).`,
    },
    {
      phase: 'requirements',
      title: 'Non-functional requirements',
      prompt: 'What matters most: speed, reliability, or something else? Do all notifications deserve the same treatment?',
      answer: `- **Reliability:** an accepted notification must not be **lost**. Losing a password-reset email is a support ticket.
- **No duplicates (best effort):** sending the same SMS twice annoys users and costs money.
- **Latency by priority:** transactional (OTP, security alerts) in **seconds**; marketing can take **minutes to hours**.
- **Scale and bursts:** campaigns send millions at once and must not delay OTPs.
- **Respect external limits:** providers (APNs, Twilio, SendGrid) have rate limits and cost per message.`,
    },
    {
      phase: 'estimation',
      title: 'Volume',
      prompt: 'Assume 10M push, 1M SMS and 5M emails per day, plus a weekly campaign to 10M users within one hour. Estimate rates and storage.',
      answer: `**Daily volume:** 10M + 1M + 5M = **16M/day** → 16M / 86.4k ≈ **~185/s** on average.

**Campaign burst:** 10M in 1 hour → 10M / 3,600 ≈ **~2.8k/s**, about **15× the average**. The system must absorb bursts without delaying transactional messages.

**Storage:** a log row per notification (~500 B: IDs, channel, status, timestamps) → 16M × 500 B ≈ **8 GB/day**, ~3 TB/year. Keep ~90 days hot, then archive.

**Cost matters:** SMS is ~$0.01 each → 1M/day ≈ **$10k/day**. Duplicates and unwanted sends cost real money.`,
    },
    {
      phase: 'api-data',
      title: 'API design',
      prompt: 'How do other services ask for a notification to be sent?',
      answer: `\`\`\`
POST /v1/notifications
  {
    "idempotencyKey": "order-123-shipped",
    "userIds": ["u1"],
    "template": "order_shipped",
    "data": { "orderId": "123", "eta": "Fri" },
    "channels": ["push", "email"],   // optional: else use preferences
    "priority": "high" | "normal" | "low",
    "sendAt": "2026-12-12T09:00:00Z"  // optional, scheduled
  }
→ 202 Accepted  { "notificationId": "n_789" }
\`\`\`
- **202, not 200:** sending is asynchronous; the caller doesn't wait for providers.
- **idempotencyKey:** the caller can safely retry; the same key never sends twice.
- Authenticate callers and **rate-limit per calling service**, so a buggy service can't spam all users.`,
    },
    {
      phase: 'api-data',
      title: 'Data model',
      prompt: 'What data does the system need to store?',
      answer: `\`\`\`
user_contacts   user_id, device_tokens[], phone, email, locale, timezone
preferences     user_id, category, channel, enabled, quiet_hours
templates       template_id, channel, locale, subject, body, version
notifications   notification_id, idempotency_key (unique),
                user_id, channel, template_id, priority,
                status (queued|sent|delivered|failed|opened),
                attempts, created_at, sent_at
\`\`\`
- Contacts and preferences are **read on every send**, so cache them.
- The \`notifications\` table is **write-heavy and append-mostly**: a good fit for Cassandra/DynamoDB, partitioned by \`notification_id\` with a secondary lookup by \`idempotency_key\`.`,
    },
    {
      phase: 'architecture',
      title: 'Simplest version: call providers directly',
      prompt: 'Draw the simplest design: a service asks, and the user receives.',
      answer: `Services call a **notification service**, which formats the message and calls the right **third-party provider** directly: **APNs/FCM** for push, an **SMS provider** (Twilio), an **email provider** (SendGrid/SES).

Problems:
- If a provider is slow or down, the notification service **blocks** and requests time out.
- A 10M-user campaign **floods** the service and delays OTPs.
- A crash mid-send **loses** messages, since nothing records what was pending.`,
      diagram: {
        addNodes: [
          { id: 'services', label: 'Client Services', kind: 'client', x: 0, y: 1, note: 'Order, auth, chat and marketing services that trigger notifications.' },
          { id: 'notif', label: 'Notification Svc', kind: 'service', x: 1, y: 1, note: 'Validates requests and formats messages.' },
          { id: 'apns', label: 'APNs / FCM', kind: 'external', x: 4, y: 0, note: 'Apple and Google push gateways.' },
          { id: 'sms', label: 'SMS Provider', kind: 'external', x: 4, y: 1, note: 'e.g. Twilio; paid per message.' },
          { id: 'email', label: 'Email Provider', kind: 'external', x: 4, y: 2, note: 'e.g. SendGrid or Amazon SES.' },
        ],
        addEdges: [
          { from: 'services', to: 'notif', label: 'send' },
          { from: 'notif', to: 'apns' },
          { from: 'notif', to: 'sms' },
          { from: 'notif', to: 'email' },
        ],
      },
    },
    {
      phase: 'architecture',
      title: 'Decouple with queues and workers',
      prompt: 'How do you stop slow providers and big campaigns from affecting the API?',
      answer: `Put **message queues** (Kafka/SQS) between accepting and sending:

1. The notification service validates the request, writes it to the log, and **enqueues one message per user per channel**. It returns 202 immediately.
2. **Per-channel queues** (push, SMS, email): a slow email provider only backs up the email queue.
3. **Channel workers** consume, call the provider, and record the result. Scale each worker pool independently.

Now provider outages and bursts are **absorbed by the queues** instead of failing requests, and nothing is lost if a worker crashes (the message is redelivered).`,
      diagram: {
        removeEdges: ['notif->apns', 'notif->sms', 'notif->email'],
        addNodes: [
          { id: 'queues', label: 'Channel Queues', kind: 'queue', x: 2, y: 1, note: 'One queue per channel; absorbs bursts and provider slowness.' },
          { id: 'workers', label: 'Channel Workers', kind: 'service', x: 3, y: 1, note: 'Consume per channel, call the provider, record the outcome.' },
        ],
        addEdges: [
          { from: 'notif', to: 'queues', label: 'enqueue' },
          { from: 'queues', to: 'workers' },
          { from: 'workers', to: 'apns', label: 'push' },
          { from: 'workers', to: 'sms', label: 'sms' },
          { from: 'workers', to: 'email', label: 'email' },
        ],
      },
    },
    {
      phase: 'architecture',
      title: 'Preferences and templates',
      prompt: 'Before enqueuing, the service must decide whether and how to send to each user. What does it look up?',
      answer: `For each target user, the notification service:
1. Loads **contacts** (device tokens, phone, email, locale, timezone).
2. Checks **preferences**: is this category allowed on this channel? Inside quiet hours? Then drop, or delay until morning (except security alerts).
3. Renders the **template** in the user's language.

Both lookups are read on every send and change rarely, so cache them aggressively (Redis or in-process with short TTLs). Rendering early means workers only deliver.

Checking preferences **centrally** (not in every calling service) guarantees opt-outs are always respected, which is also a legal requirement (e.g. GDPR, CAN-SPAM).`,
      diagram: {
        addNodes: [
          { id: 'prefs', label: 'Users & Prefs', kind: 'db', x: 1, y: 0, note: 'Contacts, opt-outs, quiet hours (cached).' },
          { id: 'templates', label: 'Templates', kind: 'db', x: 1, y: 2, note: 'Versioned per channel and language.' },
        ],
        addEdges: [
          { from: 'notif', to: 'prefs', label: 'allowed?' },
          { from: 'notif', to: 'templates', label: 'render' },
        ],
      },
    },
    {
      phase: 'deep-dive',
      title: 'Reliability: retries and dead letters',
      prompt: 'A provider returns an error or times out. What do the workers do, and how do you make sure nothing is silently lost?',
      answer: `- Every notification has a row in the **notification log** with its status. Workers update it: \`sent\`, \`failed\`, \`attempts\`.
- **Retry transient errors** (timeouts, 5xx, 429) with **exponential backoff + jitter**, up to a limit (e.g. 5 attempts).
- **Don't retry permanent errors** (invalid phone number, unregistered device token). Mark failed, and remove bad tokens from contacts.
- After the last attempt, move the message to a **dead-letter queue** for alerting and manual or automatic replay.
- Workers **ack** a queue message only after recording the result, so a crash means redelivery, not loss.

Optional: **fallback channels**, e.g. if push fails for an OTP, send SMS.`,
      diagram: {
        addNodes: [
          { id: 'log', label: 'Notif Log', kind: 'db', x: 2, y: 2, note: 'Status and attempts per notification; the source of truth.' },
          { id: 'dlq', label: 'Dead Letters', kind: 'queue', x: 3, y: 2, note: 'Messages that exhausted retries; alert and replay.' },
        ],
        addEdges: [
          { from: 'workers', to: 'log', label: 'status' },
          { from: 'workers', to: 'dlq', label: 'gave up' },
        ],
      },
    },
    {
      phase: 'deep-dive',
      title: 'Avoiding duplicates',
      prompt: 'Queues deliver at least once and callers retry. How do you avoid sending the same notification twice?',
      answer: `Duplicates can come from two places:

1. **The caller retries** (e.g. its request timed out). The notification service inserts the **idempotency key** with a **unique constraint** (or \`put-if-not-exists\`). If it already exists, return the original \`notificationId\` and send nothing.
2. **The queue redelivers** after a worker crash. Before calling the provider, the worker checks and atomically sets the log status (\`queued → sending\`). If it's already \`sent\`, skip it.

There's still a tiny window: the provider accepted the message, then the worker crashed before recording it. **Exactly-once delivery to an external provider is impossible**, so aim for at-least-once with very rare duplicates. Some providers accept their own idempotency keys, which closes the gap.`,
      diagram: {
        addEdges: [{ from: 'notif', to: 'log', label: 'dedupe key' }],
      },
    },
    {
      phase: 'deep-dive',
      title: 'Priority and rate limits',
      prompt: 'A 10M-user campaign is going out when someone requests a login code. How do you make sure the code arrives in seconds?',
      answer: `**Priority**
- Split queues by priority: **high** (OTP, security), **normal** (transactional), **low** (marketing).
- Workers always drain high first, or give each priority its own worker pool, so campaigns can never starve OTPs.

**Rate limits**
- **Per provider:** stay under each provider's send rate (token bucket in the workers). Exceeding it causes 429s and can get your account throttled.
- **Per user:** frequency caps (e.g. at most 3 marketing pushes/day), so users don't uninstall the app.
- **Per calling service:** protects users from a buggy service in a loop.

**Pace campaigns** deliberately (spread over an hour). It's kinder to providers and to your own servers handling the resulting clicks.`,
      diagram: {
        updateNodes: [{ id: 'queues', label: 'Priority Queues', note: 'Per channel and per priority; high (OTP) is never stuck behind campaigns.' }],
      },
    },
    {
      phase: 'deep-dive',
      title: 'Scheduled and bulk campaigns',
      prompt: 'Marketing wants to send a digest at 9 am in each user’s local time to 10M users. How does that work?',
      answer: `A **campaign scheduler** owns scheduled and bulk sends:

1. The campaign is stored with its audience query and send time ("9 am local").
2. At the right moments (each timezone's 9 am), the scheduler **pages through the audience in batches** (e.g. 1,000 users) and calls the notification service at **low priority**.
3. Batches are checkpointed, so a scheduler crash resumes without resending.

The notification service treats these like any other request: preferences, templates, dedupe (idempotency key \`campaign-42-user-u1\`), and pacing all apply automatically.`,
      diagram: {
        addNodes: [{ id: 'scheduler', label: 'Campaign Sched', kind: 'service', x: 0, y: 2, note: 'Sends scheduled and bulk campaigns in paced, checkpointed batches.' }],
        addEdges: [{ from: 'scheduler', to: 'notif', label: 'batches' }],
      },
    },
    {
      phase: 'deep-dive',
      title: 'Delivery and open tracking',
      prompt: 'How do you know whether a notification was delivered, opened or clicked?',
      answer: `- **Delivery:** providers report outcomes asynchronously through **webhooks** (SMS delivered/failed, email bounced or marked as spam). APNs/FCM report invalid tokens immediately but not delivery.
- **Opens/clicks:** emails include a tracking pixel and wrapped links; pushes report "opened" from the app when tapped.
- A **tracking service** receives these events and updates the notification log, plus feeds analytics (delivery rate per provider, campaign open rates).

Act on the data:
- **Hard bounces** and invalid numbers → stop sending to that address.
- Spam complaints → unsubscribe the user automatically (this protects your email domain's reputation).`,
      diagram: {
        addNodes: [{ id: 'tracking', label: 'Tracking Svc', kind: 'service', x: 4, y: 3, note: 'Receives provider webhooks and open/click events; updates the log.' }],
        addEdges: [
          { from: 'email', to: 'tracking', label: 'webhooks' },
          { from: 'tracking', to: 'log', label: 'update status' },
        ],
      },
    },
    {
      phase: 'tradeoffs',
      title: 'Bottlenecks and trade-offs',
      prompt: 'Wrap up: what are the weak points, and which trade-offs did you make?',
      answer: `**Weak points**
- **Third-party providers** are outside your control. Use multiple providers per channel with failover, and watch their error rates.
- **Notification log** takes a write per status change. Use a write-optimised store and batch status updates.
- **Campaign bursts** still load downstream systems (the app servers handling clicks). Pace them.

**Trade-offs made**
- **Asynchronous (202) API:** resilient and scalable, but callers don't learn about delivery immediately (they can query status or subscribe to callbacks).
- **At-least-once + dedupe:** no losses, with rare duplicates still possible at the provider boundary.
- **Central preferences check:** guaranteed opt-out compliance, but every send depends on that lookup (cache it).
- **Priority queues:** OTPs stay fast, at the cost of more queues and worker pools to operate.`,
    },
  ],
}
