export type Phase = 'requirements' | 'estimation' | 'api-data' | 'architecture' | 'deep-dive' | 'tradeoffs'

export const PHASES: Phase[] = ['requirements', 'estimation', 'api-data', 'architecture', 'deep-dive', 'tradeoffs']

export const PHASE_LABELS: Record<Phase, string> = {
  requirements: 'Requirements',
  estimation: 'Estimation',
  'api-data': 'API & Data',
  architecture: 'Architecture',
  'deep-dive': 'Deep Dive',
  tradeoffs: 'Trade-offs',
}

export type NodeKind = 'client' | 'lb' | 'service' | 'cache' | 'db' | 'queue' | 'cdn' | 'storage' | 'external'

export interface DiagramNode {
  id: string
  label: string
  kind: NodeKind
  /** grid column (may be fractional) */
  x: number
  /** grid row (may be fractional) */
  y: number
  /** why this component exists; shown under the answer when it is added */
  note?: string
}

export interface DiagramEdge {
  from: string
  to: string
  label?: string
}

/**
 * Changes to the cumulative diagram, applied in this order:
 * removeEdges -> removeNodes (also drops their edges) -> updateNodes -> addNodes -> addEdges.
 */
export interface DiagramChange {
  addNodes?: DiagramNode[]
  updateNodes?: (Partial<DiagramNode> & { id: string })[]
  removeNodes?: string[]
  addEdges?: DiagramEdge[]
  /** edge ids, `${from}->${to}` */
  removeEdges?: string[]
}

export interface Step {
  phase: Phase
  title: string
  /** question shown before reveal */
  prompt: string
  hints?: string[]
  /** markdown, shown on reveal */
  answer: string
  diagram?: DiagramChange
}

export type Difficulty = 'beginner' | 'intermediate' | 'advanced'

export const DIFFICULTIES: Difficulty[] = ['beginner', 'intermediate', 'advanced']

export const DIFFICULTY_LABELS: Record<Difficulty, string> = {
  beginner: 'Beginner',
  intermediate: 'Intermediate',
  advanced: 'Advanced',
}

export interface Problem {
  id: string
  title: string
  summary: string
  difficulty: Difficulty
  /** 1-4 short topic tags shown on the home page */
  tags: string[]
  steps: Step[]
}

export const edgeId = (e: DiagramEdge): string => `${e.from}->${e.to}`
