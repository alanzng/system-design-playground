import type { Problem } from '../types'

export const rideSharing: Problem = {
  id: 'ride-sharing',
  title: 'Design a Ride-Sharing App',
  summary: 'An Uber/Lyft-style service: millions of drivers streaming their location, matching a rider to a nearby driver in seconds, live trip tracking, and never double-booking a driver.',
  difficulty: 'advanced',
  tags: ['geospatial', 'matching', 'real-time'],
  steps: [
    {
      phase: 'requirements',
      title: 'Functional requirements',
      prompt: 'What must riders and drivers be able to do? What will you leave out?',
      answer: `**Riders**
- Enter pickup and destination, see a **price and ETA estimate**.
- **Request** a ride and get matched with a nearby driver.
- See the driver approaching **live on the map**, then the trip in progress.
- Pay automatically at the end.

**Drivers**
- Go online/offline; their app reports **location** continuously.
- Receive ride **offers**, accept or decline, then run the trip.

**Out of scope:** shared/pooled rides, scheduled rides, ratings, driver onboarding.`,
    },
    {
      phase: 'requirements',
      title: 'Non-functional requirements',
      prompt: 'Which qualities matter most?',
      answer: `- **Fast matching:** a rider is matched within **seconds** (~10 s is the bar).
- **Fresh locations:** driver positions at most a few seconds old.
- **Never double-book:** a driver must never be assigned two rides at once, and a ride must never get two drivers. This part needs **strong consistency**.
- **Highly available:** if requests fail, riders open another app.
- **Payments exactly once:** never charge twice.
- **Location data can be lossy:** missing one location update is fine; the next one arrives in seconds.`,
    },
    {
      phase: 'estimation',
      title: 'Location updates and rides',
      prompt: 'Assume 5M drivers online at peak, each sending a location every 4 s, and 20M rides per day. Estimate the load.',
      hints: ['Which number is much bigger: ride requests or location updates?'],
      answer: `**Location updates**
- 5M / 4 s = **~1.25M updates/s**. This is the heavy traffic.
- Each update is ~100 bytes → ~125 MB/s of incoming data.
- **Current** positions of all drivers: 5M × ~100 bytes ≈ **500 MB**. That fits in memory easily.

**Rides**
- 20M / 86,400 ≈ **~230 ride requests/s**, maybe **~1k/s** at peak.

Takeaway: there are **thousands of times more location writes than ride requests**. The location path must be extremely cheap: keep it in memory, and don't write every update to a database.`,
    },
    {
      phase: 'api-data',
      title: 'API',
      prompt: 'Sketch the endpoints for riders and drivers. Which ones should be push rather than request/response?',
      answer: `**Rider**
\`\`\`
POST /estimates   { pickup, dropoff }   → { price, eta }
POST /rides       { pickup, dropoff, estimateId }  → { rideId }
POST /rides/{id}/cancel
\`\`\`

**Driver**
\`\`\`
POST /drivers/me/status   { online: true }
POST /rides/{id}/accept | decline
POST /rides/{id}/arrived | start | complete
\`\`\`

**Over a persistent connection (WebSocket)**
- Driver → server: location every ~4 s.
- Server → driver: ride offers.
- Server → rider: "driver found", the driver's live location, status changes.

Polling for these would be slow and waste battery, so they're pushed.`,
    },
    {
      phase: 'api-data',
      title: 'Data model',
      prompt: 'What do you store about drivers and rides, and where does the live location live?',
      answer: `**Rides DB** (strongly consistent, transactional)
\`\`\`
rides(ride_id PK, rider_id, driver_id,
      status: requested | matched | arriving | in_progress
              | completed | cancelled,
      pickup, dropoff, price, created_at, ...)
drivers(driver_id PK, status: offline | available | offered | on_trip,
        current_ride_id, vehicle, ...)
\`\`\`
Status changes follow a **state machine**: only valid transitions are allowed (e.g. \`requested → matched\`, never \`completed → matched\`).

**Live locations:** an **in-memory geo index** (driver_id → lat/lng, bucketed by map cell). It isn't the source of truth for anything important, and it's rebuilt within seconds from new updates if lost.

**Location history** (for trip routes, receipts, analytics) goes to a log and cheap storage, not to the rides DB.`,
    },
    {
      phase: 'architecture',
      title: 'Rides and locations',
      prompt: 'Draw the simplest design: riders create rides, drivers report where they are.',
      answer: `- The **rider app** calls the **ride service**, which creates the ride in the **rides DB**.
- The **driver app** sends its position every few seconds to the **location service**, which updates the **geo index** in memory.

These two paths have very different loads (~1k/s vs ~1.25M/s), so they're separate services that scale independently.

Nothing connects them yet: a ride request has no way to find a driver.`,
      diagram: {
        addNodes: [
          { id: 'rider', label: 'Rider App', kind: 'client', x: 0, y: 0, note: 'Requests rides, watches the driver arrive.' },
          { id: 'driver', label: 'Driver App', kind: 'client', x: 0, y: 3, note: 'Reports location, receives and runs rides.' },
          { id: 'rides', label: 'Ride Service', kind: 'service', x: 1, y: 0, note: 'Creates rides and moves them through their states.' },
          { id: 'ridesdb', label: 'Rides DB', kind: 'db', x: 2, y: 0, note: 'Rides and driver status; transactional.' },
          { id: 'location', label: 'Location Svc', kind: 'service', x: 1, y: 3, note: 'Receives ~1.25M location updates/s.' },
          { id: 'geo', label: 'Geo Index', kind: 'cache', x: 2, y: 3, note: 'In-memory driver positions, bucketed by map cell.' },
        ],
        addEdges: [
          { from: 'rider', to: 'rides', label: 'request' },
          { from: 'rides', to: 'ridesdb' },
          { from: 'driver', to: 'location', label: 'GPS' },
          { from: 'location', to: 'geo' },
        ],
      },
    },
    {
      phase: 'architecture',
      title: 'Matching',
      prompt: 'A ride is requested. How do you find and assign a driver?',
      answer: `The **matching service**:
1. Asks the **geo index** for **available drivers near the pickup** (e.g. within 2 km).
2. Ranks them by **ETA** to the pickup (not straight-line distance: a river or a one-way street changes everything).
3. **Offers** the ride to the best driver, who has ~10 s to accept.
4. On accept, it **assigns** the driver in the rides DB **atomically**: the ride becomes \`matched\` and the driver becomes \`on_trip\`, in one transaction.
5. On decline or timeout, it offers the next driver.

Offering to **one driver at a time** keeps it simple and fair. Offering to several at once is faster, but then most drivers see offers vanish.`,
      diagram: {
        addNodes: [{ id: 'matching', label: 'Matching Svc', kind: 'service', x: 2, y: 1, note: 'Finds nearby drivers, ranks by ETA, offers, assigns.' }],
        addEdges: [
          { from: 'rides', to: 'matching', label: 'find driver' },
          { from: 'matching', to: 'geo', label: 'nearby' },
          { from: 'matching', to: 'ridesdb', label: 'assign' },
        ],
      },
    },
    {
      phase: 'architecture',
      title: 'Real-time updates',
      prompt: 'How does the offer reach the driver, and how does the rider watch the car approach?',
      answer: `A **realtime gateway** holds a **WebSocket** connection to every active app (millions of connections across many gateway servers).
- **Offers:** matching sends "offer ride X to driver D". The gateway looks up which server holds D's connection and pushes it down.
- **Live location:** once matched, the location service forwards the driver's updates to the gateway, which pushes them to **that ride's rider**. Only riders with an active ride get them, so the fan-out is 1:1.
- **Status changes** (arrived, started, completed) are pushed the same way.

Gateways keep a **connection registry** (user → gateway server) in a shared store, so any service can reach any user. If a connection drops, the app reconnects and fetches the current ride state.`,
      diagram: {
        addNodes: [{ id: 'gateway', label: 'Realtime Gateway', kind: 'lb', x: 1, y: 2, note: 'WebSocket connections to rider and driver apps.' }],
        addEdges: [
          { from: 'matching', to: 'gateway', label: 'offer' },
          { from: 'location', to: 'gateway', label: 'position' },
          { from: 'gateway', to: 'rider', label: 'live updates' },
          { from: 'gateway', to: 'driver', label: 'offers' },
        ],
      },
    },
    {
      phase: 'deep-dive',
      title: 'The geo index',
      prompt: '"Available drivers within 2 km of this point": how do you answer that in milliseconds over 5M moving drivers?',
      hints: ['What if the map were cut into cells, each with a short ID?'],
      answer: `**Divide the map into cells** and index drivers by cell:
- **Geohash:** encodes lat/lng as a string where a shared prefix means nearby (\`9q8yy\`). Cells are rectangles.
- **H3 / S2:** hexagon or square cells at many resolutions. Hexagons have equal-distance neighbours, handy for "the ring of cells around me".
- **Quadtree:** split cells until each has ≤ N drivers. It adapts to density (Manhattan vs countryside), but is harder to update as drivers move.

**Query:** take the pickup's cell plus its neighbouring cells, list the available drivers in them, then filter by exact distance.

**Update:** a location update moves the driver between cell sets only when they cross a boundary. It's an in-memory map update, cheap enough for 1.25M/s spread across servers.

**Sharding:** by **city or region**. Rides almost never cross regions, so each region's index lives on its own servers.`,
    },
    {
      phase: 'deep-dive',
      title: 'Location ingestion at scale',
      prompt: '1.25M updates per second. What exactly happens to each one, and what is stored long term?',
      answer: `For each update, the location service:
1. Validates it (plausible speed, not a GPS jump across the city).
2. Updates the driver's position in the in-memory **geo index**.
3. If the driver is on a trip, forwards it to the gateway for the rider.
4. Appends it to a **location stream** (Kafka), batched.

Downstream consumers of the stream build:
- **Trip routes** for receipts and fare calculation (distance actually driven).
- **Traffic and speed data** that improves ETAs.
- **Supply/demand heat maps** for surge pricing.

**Nothing writes every update to a transactional DB.** Losing a few updates during a failure is harmless.`,
      diagram: {
        addNodes: [{ id: 'stream', label: 'Location Stream', kind: 'queue', x: 1, y: 4, note: 'Kafka log of updates: routes, traffic, heat maps.' }],
        addEdges: [{ from: 'location', to: 'stream', label: 'batched' }],
      },
    },
    {
      phase: 'deep-dive',
      title: 'Never double-book',
      prompt: 'Two ride requests near the same driver are matched at the same moment. How do you make sure the driver gets only one?',
      answer: `Rely on the **database**, not on the geo index (which may be a few seconds stale).

- Before sending an offer, **reserve** the driver with a conditional update:
  \`UPDATE drivers SET status='offered', ride_id=:r WHERE driver_id=:d AND status='available'\`
  If no row changed, someone else got the driver first: move on to the next candidate.
- On **accept**, change the ride to \`matched\` and the driver to \`on_trip\` in **one transaction**.
- On **decline or timeout**, set the driver back to \`available\` (only if still offered *for this ride*).

**Idempotency:** the driver's app may retry "accept". Treat a repeat for the same ride as success, not as an error or a second assignment.

Also take matched drivers out of the geo index's "available" set, so other requests stop considering them.`,
    },
    {
      phase: 'deep-dive',
      title: 'ETA and surge pricing',
      prompt: 'How do you estimate how long a driver needs to reach the pickup, and set the price when demand outstrips supply?',
      answer: `**ETA**
- Model the road network as a **graph**, with edge weights = current travel time per road segment (from live traffic data built from the location stream).
- Shortest-path queries need to be fast, so use precomputed shortcuts (contraction hierarchies) rather than plain Dijkstra over a continent.
- Matching asks for ETAs from ~10 candidate drivers to one pickup in a single batch call.

**Surge pricing**
- Per cell, every minute or so, compare **demand** (open requests, app opens) with **supply** (available drivers).
- When demand is much higher, apply a **multiplier**: it rations rides and draws drivers to busy areas.
- The rider sees and accepts the price at request time. Store it on the estimate, so the price can't change after they've agreed.`,
      diagram: {
        addNodes: [{ id: 'maps', label: 'Maps & ETA', kind: 'external', x: 3, y: 1, note: 'Road graph with live traffic; batch ETA queries.' }],
        addEdges: [{ from: 'matching', to: 'maps', label: 'ETAs' }],
      },
    },
    {
      phase: 'deep-dive',
      title: 'Failures and payments',
      prompt: 'A location server crashes mid-trip, and the trip later completes. What breaks, and how do you charge the rider exactly once?',
      answer: `**Losing location state**
- The geo index is rebuilt from the next round of updates (within ~4 s). Matching in that region briefly sees fewer drivers.
- Run location servers per region with replicas, so a crash affects only part of a city for a few seconds.

**Losing a WebSocket gateway**
- Apps reconnect to another gateway and fetch the current ride state. Nothing important lived only in the connection.

**Payments**
- On \`complete\`, the ride service writes the final fare and publishes a "trip completed" event.
- A payment worker charges the card through the payment provider with an **idempotency key = ride_id**. Retries can't charge twice.
- Failed charges retry with backoff, and the trip still completes for the rider. Payment is decoupled from the ride.`,
    },
    {
      phase: 'tradeoffs',
      title: 'Bottlenecks and trade-offs',
      prompt: 'Wrap up: what are the bottlenecks, and which trade-offs did you make?',
      answer: `**Bottlenecks**
- **Location writes** (1.25M/s): in-memory index, sharded by region, no DB writes per update.
- **Millions of open connections:** horizontally scaled gateways with a connection registry.
- **Dense hotspots** (airports, concerts): smaller cells, and batching or queueing riders there.

**Trade-offs made**
- **Lossy, eventually consistent locations** but a **strongly consistent assignment**: speed where it's safe, correctness where it matters.
- **Offer to one driver at a time:** fair and simple, but slower matching when drivers decline.
- **Sharding by region:** keeps everything local and fast, but trips across region borders need special handling.
- **Surge pricing:** balances supply and demand, at a cost in rider goodwill.`,
    },
  ],
}
