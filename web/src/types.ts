export type MoveClass =
  | 'brilliant'
  | 'great'
  | 'best'
  | 'excellent'
  | 'good'
  | 'book'
  | 'forced'
  | 'inaccuracy'
  | 'mistake'
  | 'miss'
  | 'blunder'

export type EvalScore =
  | { cp: number; mate?: never; win?: never }
  | { mate: number; cp?: never; win?: 'white' | 'black' }

export interface OpeningInfo {
  eco: string
  name: string
}

export interface PlayerSummary {
  name: string
  elo: number | null
  accuracy: number | null
  est_rating: number | null
  counts: Record<MoveClass, number>
}

export interface MoveReview {
  ply: number
  num: number
  color: 'white' | 'black'
  san: string
  uci: string
  cls: MoveClass
  best_san: string | null
  best_uci: string | null
  pv: string[]
  eval: EvalScore
  loss: number
  acc: number
  fen_before: string
  fen: string
  opening: string | null
}

export interface ReviewResult {
  engine: string
  depth: number | null
  headers: Record<string, string>
  result: string
  opening: OpeningInfo | null
  start_eval: EvalScore
  white: PlayerSummary
  black: PlayerSummary
  graph: number[]
  moves: MoveReview[]
  partial?: boolean
  totalMoves?: number
  pgn?: string
}

export interface HealthStatus {
  ok: boolean
  engine: string
  found: boolean
}

export interface ChesscomPlayer {
  username: string
  rating: number
  result: string
}

export interface ChesscomGame {
  url: string
  time_class: string
  end_time: number
  white: ChesscomPlayer
  black: ChesscomPlayer
  pgn: string
}

export type DepthOption = 14 | 18 | 22

export interface LiveLine {
  eval: EvalScore
  pv_san: string[]
  pv_uci: string[]
}

export interface LiveInfo {
  type: 'info'
  fen: string
  depth: number
  lines: LiveLine[]
}
