import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Chessboard } from 'react-chessboard'
import type { Arrow, SquareRenderer } from 'react-chessboard'
import type { MoveReview, PlayerSummary, ReviewResult } from '../types'
import { LABEL_ORDER, LABELS } from '../lib/labels'
import { EvalBar } from './EvalBar'
import { EvalGraph } from './EvalGraph'
import { LabelBadge } from './LabelBadge'

interface Props {
  data: ReviewResult
  onBack: () => void
  theme: 'dark' | 'light'
  onToggleTheme: () => void
}

const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1'

function moveComment(m: MoveReview | null): string {
  if (!m) return 'Starting position'
  const meta = LABELS[m.cls]
  const base = `${m.san} is ${meta.label.toLowerCase()}`
  if (m.best_san && m.best_san !== m.san && m.cls !== 'book') {
    return `${base}. Best was ${m.best_san}`
  }
  return base
}

function PlayerCard({
  side,
  player,
}: {
  side: 'White' | 'Black'
  player: PlayerSummary
}) {
  return (
    <div className="rounded-md border border-[var(--border)] bg-[var(--surface)] px-3.5 py-2.5 space-y-1">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <span
            className={`w-2.5 h-2.5 rounded-xs shrink-0 border border-[var(--border)] ${
              side === 'White' ? 'bg-[#f0f1f4]' : 'bg-[#22252b]'
            }`}
          />
          <span className="text-sm font-semibold truncate">{player.name}</span>
        </div>
        {player.elo != null && (
          <span className="text-xs text-[var(--muted)] tabular-nums shrink-0">{player.elo}</span>
        )}
      </div>
      <div className="flex items-center justify-between text-xs text-[var(--muted)] tabular-nums">
        <span>
          Accuracy{' '}
          <strong className="text-[var(--text)] font-semibold">
            {player.accuracy != null ? `${player.accuracy.toFixed(1)}%` : '-'}
          </strong>
        </span>
        <span>
          Est.{' '}
          <strong className="text-[var(--text)] font-semibold">
            {player.est_rating ?? '-'}
          </strong>
        </span>
      </div>
    </div>
  )
}

export function Review({ data, onBack, theme, onToggleTheme }: Props) {
  const [ply, setPly] = useState(0)
  const [orientation, setOrientation] = useState<'white' | 'black'>('white')
  const [onlyMistakes, setOnlyMistakes] = useState(false)
  const activeMoveRef = useRef<HTMLButtonElement | null>(null)

  const maxPly = data.moves.length
  const currentMove = ply > 0 ? data.moves[ply - 1] : null
  const fen = currentMove ? currentMove.fen : START_FEN
  const currentEval = currentMove ? currentMove.eval : data.start_eval

  const mistakePlies = useMemo(
    () => data.moves.filter((m) => LABELS[m.cls].isMistake).map((m) => m.ply),
    [data.moves]
  )

  const goPrev = useCallback(() => {
    if (onlyMistakes) {
      const prev = [...mistakePlies].reverse().find((p) => p < ply)
      setPly(prev ?? 0)
    } else {
      setPly((p) => Math.max(0, p - 1))
    }
  }, [onlyMistakes, mistakePlies, ply])

  const goNext = useCallback(() => {
    if (onlyMistakes) {
      const next = mistakePlies.find((p) => p > ply)
      if (next !== undefined) setPly(next)
    } else {
      setPly((p) => Math.min(maxPly, p + 1))
    }
  }, [onlyMistakes, mistakePlies, ply, maxPly])

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) {
        return
      }
      if (e.key === 'ArrowLeft') {
        e.preventDefault()
        goPrev()
      } else if (e.key === 'ArrowRight') {
        e.preventDefault()
        goNext()
      } else if (e.key === 'Home') {
        e.preventDefault()
        setPly(0)
      } else if (e.key === 'End') {
        e.preventDefault()
        setPly(maxPly)
      } else if (e.key === 'f' || e.key === 'F') {
        setOrientation((o) => (o === 'white' ? 'black' : 'white'))
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [goPrev, goNext, maxPly])

  useEffect(() => {
    activeMoveRef.current?.scrollIntoView({ block: 'nearest' })
  }, [ply])

  const arrows: Arrow[] = useMemo(() => {
    if (!currentMove?.best_uci || currentMove.best_uci === currentMove.uci) return []
    if (currentMove.cls === 'book') return []
    return [
      {
        startSquare: currentMove.best_uci.slice(0, 2),
        endSquare: currentMove.best_uci.slice(2, 4),
        color: 'rgba(152, 188, 75, 0.88)',
      },
    ]
  }, [currentMove])

  const squareStyles = useMemo(() => {
    if (!currentMove) return {}
    const from = currentMove.uci.slice(0, 2)
    const to = currentMove.uci.slice(2, 4)
    const color = LABELS[currentMove.cls].color
    return {
      [from]: { backgroundColor: 'rgba(255, 255, 0, 0.14)' },
      [to]: { backgroundColor: `${color}33` },
    }
  }, [currentMove])

  const destSquare = currentMove ? currentMove.uci.slice(2, 4) : null

  const squareRenderer: SquareRenderer = useCallback(
    ({ square, children }) => (
      <div className="relative w-full h-full">
        {children}
        {destSquare === square && currentMove && (
          <div className="absolute top-0.5 right-0.5 z-20 pointer-events-none">
            <LabelBadge cls={currentMove.cls} size="md" />
          </div>
        )}
      </div>
    ),
    [destSquare, currentMove]
  )

  const moveRows = useMemo(() => {
    const rows: { num: number; white?: MoveReview; black?: MoveReview }[] = []
    for (const m of data.moves) {
      if (m.color === 'white') {
        rows.push({ num: m.num, white: m })
      } else {
        const last = rows[rows.length - 1]
        if (last && last.num === m.num && !last.black) {
          last.black = m
        } else {
          rows.push({ num: m.num, black: m })
        }
      }
    }
    return rows
  }, [data.moves])

  const visibleCounts = useMemo(
    () =>
      LABEL_ORDER.filter(
        (k) => data.white.counts[k] > 0 || data.black.counts[k] > 0 || k === 'brilliant' || k === 'blunder'
      ),
    [data]
  )

  return (
    <div className="min-h-screen flex flex-col">
      <header className="border-b border-[var(--border)] bg-[var(--surface)]">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-12 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={onBack}
              className="px-2.5 py-1 text-xs font-medium rounded border border-[var(--border)] bg-[var(--surface-2)] text-[var(--text)] hover:border-[var(--muted)]"
            >
              Back
            </button>
            <span className="text-sm font-medium truncate">
              {data.white.name} vs {data.black.name}
            </span>
            <span className="text-xs text-[var(--muted)] shrink-0">{data.result}</span>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <span className="hidden sm:inline text-xs text-[var(--muted)]">
              {data.engine} {data.depth ? `(d${data.depth})` : ''}
            </span>
            <button
              type="button"
              onClick={onToggleTheme}
              className="px-2.5 py-1 text-xs font-medium rounded border border-[var(--border)] bg-[var(--surface-2)] text-[var(--text)] hover:border-[var(--muted)]"
            >
              {theme === 'dark' ? 'Light' : 'Dark'}
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-6xl w-full mx-auto px-4 sm:px-6 py-5">
        <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,520px)_1fr] gap-6 items-start">
          {/* Left column: Eval bar + Board + Controls + Graph */}
          <div className="space-y-3">
            <div className="flex gap-2.5 items-stretch">
              <EvalBar evalScore={currentEval} orientation={orientation} />
              <div className="flex-1 aspect-square max-w-[480px] rounded overflow-hidden border border-[var(--border)]">
                <Chessboard
                  options={{
                    position: fen,
                    boardOrientation: orientation,
                    allowDragging: false,
                    arrows,
                    squareStyles,
                    squareRenderer,
                    animationDurationInMs: 120,
                    darkSquareStyle: { backgroundColor: '#769656' },
                    lightSquareStyle: { backgroundColor: '#eeeed2' },
                  }}
                />
              </div>
            </div>

            {/* Navigation & toggles */}
            <div className="flex flex-wrap items-center justify-between gap-2 max-w-[520px]">
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => setPly(0)}
                  disabled={ply === 0}
                  title="Start (Home)"
                  className="px-2.5 py-1.5 text-xs font-mono rounded border border-[var(--border)] bg-[var(--surface)] hover:bg-[var(--surface-2)]"
                >
                  |&lt;
                </button>
                <button
                  type="button"
                  onClick={goPrev}
                  disabled={ply === 0}
                  title="Previous (Left Arrow)"
                  className="px-3 py-1.5 text-xs font-mono rounded border border-[var(--border)] bg-[var(--surface)] hover:bg-[var(--surface-2)]"
                >
                  &lt;
                </button>
                <button
                  type="button"
                  onClick={goNext}
                  disabled={ply >= maxPly}
                  title="Next (Right Arrow)"
                  className="px-3 py-1.5 text-xs font-mono rounded border border-[var(--border)] bg-[var(--surface)] hover:bg-[var(--surface-2)]"
                >
                  &gt;
                </button>
                <button
                  type="button"
                  onClick={() => setPly(maxPly)}
                  disabled={ply >= maxPly}
                  title="End (End)"
                  className="px-2.5 py-1.5 text-xs font-mono rounded border border-[var(--border)] bg-[var(--surface)] hover:bg-[var(--surface-2)]"
                >
                  &gt;|
                </button>
              </div>

              <div className="flex items-center gap-2">
                <label className="flex items-center gap-1.5 text-xs text-[var(--muted)] cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={onlyMistakes}
                    onChange={(e) => setOnlyMistakes(e.target.checked)}
                    className="accent-[var(--accent)]"
                  />
                  Only mistakes ({mistakePlies.length})
                </label>
                <button
                  type="button"
                  onClick={() => setOrientation((o) => (o === 'white' ? 'black' : 'white'))}
                  title="Flip board (F)"
                  className="px-2.5 py-1.5 text-xs rounded border border-[var(--border)] bg-[var(--surface)] hover:bg-[var(--surface-2)]"
                >
                  Flip
                </button>
              </div>
            </div>

            <div className="max-w-[520px]">
              <EvalGraph graph={data.graph} ply={ply} onSelectPly={setPly} />
            </div>
          </div>

          {/* Right column: Players, Comment, Opening, Moves, Counts */}
          <div className="space-y-4 min-w-0">
            <div className="grid grid-cols-2 gap-3">
              <PlayerCard side="White" player={data.white} />
              <PlayerCard side="Black" player={data.black} />
            </div>

            {/* Current move comment & PV */}
            <div className="rounded-md border border-[var(--border)] bg-[var(--surface)] px-4 py-3 space-y-1.5">
              <div className="flex items-center gap-2">
                {currentMove && <LabelBadge cls={currentMove.cls} size="md" />}
                <span className="text-sm font-medium">{moveComment(currentMove)}</span>
              </div>
              {currentMove && currentMove.pv.length > 0 && (
                <div className="text-xs font-mono text-[var(--muted)] truncate" title={currentMove.pv.join(' ')}>
                  Best line: {currentMove.pv.join(' ')}
                </div>
              )}
              {data.opening && (
                <div className="text-xs text-[var(--muted)] pt-0.5">
                  {data.opening.eco} {data.opening.name}
                </div>
              )}
            </div>

            {/* Move list */}
            <div className="rounded-md border border-[var(--border)] bg-[var(--surface)] overflow-hidden">
              <div className="px-3 py-2 border-b border-[var(--border)] text-xs font-medium text-[var(--muted)] flex justify-between">
                <span>Moves</span>
                <span className="tabular-nums">
                  {ply}/{maxPly}
                </span>
              </div>
              <div className="max-h-64 overflow-y-auto divide-y divide-[var(--border)]/50 text-sm">
                {moveRows.map((row) => (
                  <div key={row.num} className="grid grid-cols-[44px_1fr_1fr] items-center">
                    <span className="px-2.5 py-1.5 text-xs text-[var(--muted)] tabular-nums">
                      {row.num}.
                    </span>
                    {[row.white, row.black].map((m, idx) =>
                      m ? (
                        <button
                          key={m.ply}
                          ref={m.ply === ply ? activeMoveRef : null}
                          type="button"
                          onClick={() => setPly(m.ply)}
                          className={`px-2.5 py-1.5 text-left flex items-center gap-1.5 transition-colors ${
                            m.ply === ply
                              ? 'bg-[var(--accent)]/20 text-[var(--text)] font-semibold'
                              : 'hover:bg-[var(--surface-2)]'
                          } ${
                            onlyMistakes && !LABELS[m.cls].isMistake ? 'opacity-45' : ''
                          }`}
                        >
                          <LabelBadge cls={m.cls} size="sm" />
                          <span className="font-mono text-xs">{m.san}</span>
                        </button>
                      ) : (
                        <span key={idx} className="px-2.5 py-1.5" />
                      )
                    )}
                  </div>
                ))}
              </div>
            </div>

            {/* Counts table */}
            <div className="rounded-md border border-[var(--border)] bg-[var(--surface)] overflow-hidden">
              <div className="grid grid-cols-[1fr_56px_56px] px-3 py-2 border-b border-[var(--border)] text-xs font-medium text-[var(--muted)]">
                <span>Move quality</span>
                <span className="text-right">White</span>
                <span className="text-right">Black</span>
              </div>
              <div className="divide-y divide-[var(--border)]/50 text-xs">
                {visibleCounts.map((k) => (
                  <div key={k} className="grid grid-cols-[1fr_56px_56px] items-center px-3 py-1.5">
                    <div className="flex items-center gap-2">
                      <LabelBadge cls={k} size="sm" />
                      <span>{LABELS[k].label}</span>
                    </div>
                    <span className="text-right tabular-nums font-medium">{data.white.counts[k]}</span>
                    <span className="text-right tabular-nums font-medium">{data.black.counts[k]}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      </main>
    </div>
  )
}
