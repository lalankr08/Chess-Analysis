import { useCallback, useEffect, useMemo, useState } from 'react'
import { Chess } from 'chess.js'
import { Chessboard } from 'react-chessboard'
import type { Arrow, PieceDropHandlerArgs, SquareHandlerArgs, SquareRenderer } from 'react-chessboard'
import type { PlayerSummary } from '../types'
import type { MoveNode } from '../lib/tree'
import { LABELS } from '../lib/labels'
import { LabelBadge } from './LabelBadge'

interface Props {
  node: MoveNode
  orientation: 'white' | 'black'
  white: PlayerSummary
  black: PlayerSummary
  showBestArrow: boolean
  hintArrowUci?: string | null
  onPlayMove: (from: string, to: string, promotion?: string) => void
}

function PlayerStrip({
  side,
  player,
}: {
  side: 'white' | 'black'
  player: PlayerSummary
}) {
  return (
    <div className="flex items-center justify-between px-1 py-1.5 text-sm">
      <div className="flex items-center gap-2 min-w-0">
        <span
          className={`w-3 h-3 rounded-[3px] shrink-0 border border-[var(--border)] ${
            side === 'white' ? 'bg-[#f0f1f4]' : 'bg-[#22201d]'
          }`}
        />
        <span className="font-semibold truncate">{player.name}</span>
        {player.elo != null && (
          <span className="text-xs text-[var(--muted)] tabular-nums">({player.elo})</span>
        )}
      </div>
      {player.accuracy != null && (
        <span className="text-xs text-[var(--muted)] tabular-nums shrink-0">
          <strong className="text-[var(--text)] font-semibold">{player.accuracy.toFixed(1)}%</strong>
          {player.est_rating ? ` · ${player.est_rating}` : ''}
        </span>
      )}
    </div>
  )
}

export function Board({
  node,
  orientation,
  white,
  black,
  showBestArrow,
  hintArrowUci,
  onPlayMove,
}: Props) {
  const [selectedSq, setSelectedSq] = useState<string | null>(null)
  const [promo, setPromo] = useState<{ from: string; to: string; color: 'w' | 'b' } | null>(null)

  useEffect(() => {
    setSelectedSq(null)
    setPromo(null)
  }, [node.id, node.fen])

  const chess = useMemo(() => {
    const c = new Chess()
    try {
      c.load(node.fen)
    } catch {
      // ignore
    }
    return c
  }, [node.fen])

  const legalTargets = useMemo(() => {
    if (!selectedSq) return new Set<string>()
    const moves = chess.moves({ square: selectedSq as Parameters<Chess['moves']>[0]['square'], verbose: true })
    return new Set(moves.map((m) => m.to))
  }, [chess, selectedSq])

  const tryMove = useCallback(
    (from: string, to: string): boolean => {
      if (from === to) return false
      const moves = chess.moves({ square: from as Parameters<Chess['moves']>[0]['square'], verbose: true })
      const match = moves.find((m) => m.to === to)
      if (!match) return false
      if (match.promotion) {
        setPromo({ from, to, color: chess.turn() })
        setSelectedSq(null)
        return true
      }
      setSelectedSq(null)
      onPlayMove(from, to)
      return true
    },
    [chess, onPlayMove]
  )

  const handleDrop = useCallback(
    ({ sourceSquare, targetSquare }: PieceDropHandlerArgs): boolean => {
      if (!targetSquare) return false
      return tryMove(sourceSquare, targetSquare)
    },
    [tryMove]
  )

  const handleSquareClick = useCallback(
    ({ square }: SquareHandlerArgs) => {
      if (promo) return
      if (selectedSq) {
        if (square === selectedSq) {
          setSelectedSq(null)
          return
        }
        if (tryMove(selectedSq, square)) return
      }
      const p = chess.get(square as Parameters<Chess['get']>[0])
      if (p && p.color === chess.turn()) {
        setSelectedSq(square)
      } else {
        setSelectedSq(null)
      }
    },
    [chess, promo, selectedSq, tryMove]
  )

  const arrows: Arrow[] = useMemo(() => {
    const uci = hintArrowUci || (showBestArrow && node.data?.best_uci && node.data.best_uci !== node.uci && node.data.cls !== 'book' ? node.data.best_uci : null)
    if (!uci || uci.length < 4) return []
    return [
      {
        startSquare: uci.slice(0, 2),
        endSquare: uci.slice(2, 4),
        color: 'rgba(129, 182, 76, 0.9)',
      },
    ]
  }, [hintArrowUci, showBestArrow, node])

  const squareStyles = useMemo(() => {
    const styles: Record<string, React.CSSProperties> = {}
    if (node.uci && node.uci.length >= 4) {
      const from = node.uci.slice(0, 2)
      const to = node.uci.slice(2, 4)
      const color = node.data ? LABELS[node.data.cls].color : '#81b64c'
      styles[from] = { backgroundColor: 'rgba(255, 255, 0, 0.16)' }
      styles[to] = { backgroundColor: `${color}33` }
    }
    if (selectedSq) {
      styles[selectedSq] = { backgroundColor: 'rgba(129, 182, 76, 0.35)' }
    }
    return styles
  }, [node, selectedSq])

  const destSquare = node.uci && node.uci.length >= 4 ? node.uci.slice(2, 4) : null

  const squareRenderer: SquareRenderer = useCallback(
    ({ square, children }) => {
      const isTarget = legalTargets.has(square)
      return (
        <div className="relative w-full h-full">
          {children}
          {isTarget && (
            <div className="absolute inset-0 flex items-center justify-center pointer-events-none z-10">
              <div className="w-3 h-3 rounded-full bg-black/25" />
            </div>
          )}
          {destSquare === square && (node.pending || node.data) && (
            <div className="absolute top-0.5 right-0.5 z-20 pointer-events-none">
              {node.pending ? (
                <span className="w-5 h-5 rounded-full bg-[#302e2b] border border-[#5c5954] inline-flex items-center justify-center">
                  <span className="w-2.5 h-2.5 rounded-full border-2 border-[#e8e6e3] border-t-transparent animate-spin" />
                </span>
              ) : node.data ? (
                <LabelBadge cls={node.data.cls} size="md" />
              ) : null}
            </div>
          )}
        </div>
      )
    },
    [destSquare, legalTargets, node.data, node.pending]
  )

  const topSide = orientation === 'white' ? 'black' : 'white'
  const botSide = orientation === 'white' ? 'white' : 'black'

  return (
    <div className="w-full max-w-[520px]">
      <PlayerStrip side={topSide} player={topSide === 'white' ? white : black} />

      <div className="relative aspect-square w-full rounded-[8px] overflow-hidden border border-[var(--border)]">
        <Chessboard
          options={{
            position: node.fen,
            boardOrientation: orientation,
            allowDragging: true,
            onPieceDrop: handleDrop,
            onSquareClick: handleSquareClick,
            arrows,
            squareStyles,
            squareRenderer,
            animationDurationInMs: 120,
            darkSquareStyle: { backgroundColor: '#769656' },
            lightSquareStyle: { backgroundColor: '#eeeed2' },
          }}
        />

        {promo && (
          <div className="absolute inset-0 bg-black/45 z-30 flex items-center justify-center">
            <div className="rounded-[8px] border border-[var(--border)] bg-[var(--surface)] p-2 flex items-center gap-2">
              {(['q', 'r', 'b', 'n'] as const).map((piece) => (
                <button
                  key={piece}
                  type="button"
                  onClick={() => {
                    const { from, to } = promo
                    setPromo(null)
                    onPlayMove(from, to, piece)
                  }}
                  className="w-10 h-10 rounded-[6px] bg-[var(--surface-2)] hover:bg-[var(--accent)] hover:text-[var(--accent-fg)] font-semibold uppercase text-sm"
                >
                  {piece}
                </button>
              ))}
              <button
                type="button"
                onClick={() => setPromo(null)}
                className="px-2 py-1 text-xs text-[var(--muted)] hover:text-[var(--text)]"
              >
                Cancel
              </button>
            </div>
          </div>
        )}
      </div>

      <PlayerStrip side={botSide} player={botSide === 'white' ? white : black} />
    </div>
  )
}
