import { Chess } from 'chess.js'
import { LABEL_ORDER } from './labels'
import type { DepthOption, MoveClass, ReviewResult } from '../types'
import { START_FEN, type MoveNode, type TreeState } from './tree'

function zeroCounts(): Record<MoveClass, number> {
  const c = {} as Record<MoveClass, number>
  for (const k of LABEL_ORDER) c[k] = 0
  return c
}

export function buildSkeletonFromPgn(
  pgn: string,
  depth: DepthOption,
  partialData?: ReviewResult | null,
  markPending = true
): { result: ReviewResult; tree: TreeState } {
  const c = new Chess()
  c.loadPgn(pgn)
  const headers = c.header()
  const history = c.history({ verbose: true })

  const replay = new Chess()
  const rootId = 'm0'
  const nodes: Record<string, MoveNode> = {
    [rootId]: {
      id: rootId,
      fen: replay.fen() || START_FEN,
      san: null,
      uci: null,
      parentId: null,
      children: [],
      data: null,
      isMain: true,
    },
  }

  let prevId = rootId
  history.forEach((m, idx) => {
    replay.move(m.san)
    const id = `m${idx + 1}`
    const existing = partialData?.moves[idx] ?? null
    nodes[id] = {
      id,
      fen: replay.fen(),
      san: m.san,
      uci: m.from + m.to + (m.promotion ?? ''),
      parentId: prevId,
      children: [],
      data: existing,
      isMain: true,
      pending: existing ? false : markPending,
    }
    nodes[prevId].children.push(id)
    prevId = id
  })

  const whiteElo = headers.WhiteElo ? parseInt(headers.WhiteElo, 10) : null
  const blackElo = headers.BlackElo ? parseInt(headers.BlackElo, 10) : null

  const result: ReviewResult = partialData
    ? {
        ...partialData,
        partial: true,
        totalMoves: history.length,
      }
    : {
        engine: 'Stockfish',
        depth,
        headers: Object.fromEntries(
          Object.entries(headers).filter((e): e is [string, string] => typeof e[1] === 'string')
        ),
        result: headers.Result || '*',
        opening: null,
        start_eval: { cp: 0 },
        white: {
          name: headers.White || 'White',
          elo: Number.isNaN(whiteElo) ? null : whiteElo,
          accuracy: null,
          est_rating: null,
          counts: zeroCounts(),
        },
        black: {
          name: headers.Black || 'Black',
          elo: Number.isNaN(blackElo) ? null : blackElo,
          accuracy: null,
          est_rating: null,
          counts: zeroCounts(),
        },
        graph: [],
        moves: [],
        partial: true,
        totalMoves: history.length,
      }

  return {
    result,
    tree: {
      nodes,
      rootId,
      curId: rootId,
      lastMainId: rootId,
    },
  }
}
