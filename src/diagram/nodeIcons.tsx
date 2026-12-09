import { ArrowsSplit, Cube, Database, Desktop, Globe, HardDrives, Lightning, Plugs, Queue, type Icon } from '@phosphor-icons/react'
import type { NodeKind } from '../content/types'

/** Each kind has its own colour token, icon and name, so meaning never depends on colour alone. */
export const NODE_KINDS: Record<NodeKind, { Icon: Icon; color: string; name: string }> = {
  client: { Icon: Desktop, color: 'var(--kind-client)', name: 'Client' },
  lb: { Icon: ArrowsSplit, color: 'var(--kind-lb)', name: 'Load balancer' },
  service: { Icon: Cube, color: 'var(--kind-service)', name: 'Service' },
  cache: { Icon: Lightning, color: 'var(--kind-cache)', name: 'Cache' },
  db: { Icon: Database, color: 'var(--kind-db)', name: 'Database' },
  queue: { Icon: Queue, color: 'var(--kind-queue)', name: 'Queue' },
  cdn: { Icon: Globe, color: 'var(--kind-cdn)', name: 'CDN' },
  storage: { Icon: HardDrives, color: 'var(--kind-storage)', name: 'Object storage' },
  external: { Icon: Plugs, color: 'var(--kind-external)', name: 'External service' },
}
