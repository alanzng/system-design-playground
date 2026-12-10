import { AnimatePresence, motion } from 'motion/react'
import { edgeId, type DiagramNode } from '../content/types'
import type { DiagramView } from './diagramAt'
import { NODE_KINDS } from './nodeIcons'

const CELL_X = 240
const CELL_Y = 120
const NODE_W = 170
const NODE_H = 56
const PAD = 40

const center = (n: DiagramNode) => ({ x: n.x * CELL_X + NODE_W / 2, y: n.y * CELL_Y + NODE_H / 2 })

/** Point where the ray from the box centre towards `to` leaves the box. */
function borderPoint(from: { x: number; y: number }, to: { x: number; y: number }) {
  const dx = to.x - from.x
  const dy = to.y - from.y
  if (dx === 0 && dy === 0) return from
  const t = Math.min(dx === 0 ? Infinity : NODE_W / 2 / Math.abs(dx), dy === 0 ? Infinity : NODE_H / 2 / Math.abs(dy))
  return { x: from.x + dx * t, y: from.y + dy * t }
}

const spring = { type: 'spring', stiffness: 260, damping: 26 } as const

export function Diagram({ view }: { view: DiagramView }) {
  if (view.nodes.length === 0) {
    return (
      <div className="diagram diagram--empty">
        <p>The architecture will appear here as you reveal steps.</p>
      </div>
    )
  }

  const xs = view.nodes.map((n) => n.x * CELL_X)
  const ys = view.nodes.map((n) => n.y * CELL_Y)
  const minX = Math.min(...xs) - PAD
  const minY = Math.min(...ys) - PAD
  const width = Math.max(...xs) + NODE_W + PAD - minX
  const height = Math.max(...ys) + NODE_H + PAD - minY
  const byId = new Map(view.nodes.map((n) => [n.id, n]))

  return (
    <div className="diagram">
      <svg
        viewBox={`${minX} ${minY} ${width} ${height}`}
        role="img"
        aria-label={`Architecture diagram: ${view.nodes.map((n) => n.label).join(', ')}`}
      >
        <defs>
          <marker id="arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
            <path d="M0,0 L10,5 L0,10 z" fill="var(--edge)" />
          </marker>
          <marker id="arrow-hl" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
            <path d="M0,0 L10,5 L0,10 z" fill="var(--accent)" />
          </marker>
        </defs>

        <AnimatePresence>
          {view.edges.map((e) => {
            const a = byId.get(e.from)
            const b = byId.get(e.to)
            if (!a || !b) return null
            const id = edgeId(e)
            const hl = view.highlighted.has(id)
            const p1 = borderPoint(center(a), center(b))
            const p2 = borderPoint(center(b), center(a))
            const mid = { x: (p1.x + p2.x) / 2, y: (p1.y + p2.y) / 2 }
            return (
              <motion.g key={id} className={hl ? 'edge edge--hl' : 'edge'} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0, transition: { duration: 0.18 } }}>
                <motion.line
                  initial={{ pathLength: 0, x1: p1.x, y1: p1.y, x2: p2.x, y2: p2.y }}
                  animate={{ pathLength: 1, x1: p1.x, y1: p1.y, x2: p2.x, y2: p2.y }}
                  transition={{ pathLength: { duration: 0.45, delay: 0.15 }, default: spring }}
                  markerEnd={`url(#${hl ? 'arrow-hl' : 'arrow'})`}
                />
                {e.label && (
                  <motion.text className="edge__label" initial={{ x: mid.x, y: mid.y - 6 }} animate={{ x: mid.x, y: mid.y - 6 }} transition={spring} textAnchor="middle">
                    {e.label}
                  </motion.text>
                )}
              </motion.g>
            )
          })}
        </AnimatePresence>

        <AnimatePresence>
          {view.nodes.map((n) => {
            const kind = NODE_KINDS[n.kind]
            const hl = view.highlighted.has(n.id)
            return (
              <motion.g
                key={n.id}
                className={hl ? 'node node--hl' : 'node'}
                style={{ ['--node-color' as string]: kind.color }}
                initial={{ opacity: 0, scale: 0.85, x: n.x * CELL_X, y: n.y * CELL_Y }}
                animate={{ opacity: 1, scale: 1, x: n.x * CELL_X, y: n.y * CELL_Y }}
                exit={{ opacity: 0, scale: 0.85, transition: { duration: 0.18 } }}
                transition={spring}
              >
                <title>{`${kind.name}: ${n.label}`}</title>
                <rect width={NODE_W} height={NODE_H} rx={10} />
                <rect className="node__stripe" width={4} height={NODE_H - 20} x={0} y={10} rx={2} />
                <kind.Icon x={14} y={NODE_H / 2 - 11} size={22} weight="duotone" color={kind.color} aria-hidden />
                <text x={44} y={NODE_H / 2} dominantBaseline="central">
                  {n.label}
                </text>
              </motion.g>
            )
          })}
        </AnimatePresence>
      </svg>
    </div>
  )
}
