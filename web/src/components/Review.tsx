import { useCallback, useEffect, useMemo, useReducer, useState } from 'react'
import { Chess } from 'chess.js'
import { API_BASE } from '../config'
import {
  getLiveEnginePref,
  getMutePref,
  setLastSession,
  setLiveEnginePref,
  setMutePref,
} from '../lib/cache'
import { LABEL_ORDER, LABELS } from '../lib/labels'
import { playMoveSound } from '../lib/sound'
import { buildInitialTree, treeReducer, type TreeState } from '../lib/tree'
import type { DepthOption, LiveInfo, MoveReview, ReviewResult } from '../types'
import { Board } from './Board'
import { CoachLine, type RetryState } from './CoachLine'
import { EngineLines } from './EngineLines'
import { EvalBar } from './EvalBar'
import { EvalGraph } from './EvalGraph'
import { LabelBadge } from './LabelBadge'
import { MoveList } from './MoveList'
import { Toast } from './Toast'

interface Props {
  data: ReviewResult
  savedTree?: TreeState | null
  depth: DepthOption
  onDepthChange: (d: DepthOption) => void
  streamProgress?: { done: number; total: number } | null
  lastStreamedMove?: { ply: number; move: MoveReview } | null
  onResumeReview?: () => void
  onStopReview?: () => void
  onBack: () => void
  theme: 'dark' | 'light'
  onToggleTheme: () => void
}

const DEPTHS: { value: DepthOption; label: string }[] = [
  { value: 14, label: '14' },
  { value: 18, label: '18' },
  { value: 22, label: '22' },
]

const GOOD_RETRY = new Set(['best', 'excellent', 'great', 'brilliant'])

export function Review({
  data,
  savedTree,
  depth,
  onDepthChange,
  streamProgress,
  lastStreamedMove,
  onResumeReview,
  onStopReview,
  onBack,
  theme,
  onToggleTheme,
}: Props) {
  const [tree, dispatch] = useReducer(
    treeReducer,
    undefined,
    () => savedTree && savedTree.nodes[savedTree.rootId] ? savedTree : buildInitialTree(data)
  )
  const [orientation, setOrientation] = useState<'white' | 'black'>('white')
  const [onlyMistakes, setOnlyMistakes] = useState(false)
  const [liveOn, setLiveOn] = useState(() => getLiveEnginePref())
  const [liveInfo, setLiveInfo] = useState<LiveInfo | null>(null)
  const [muted, setMuted] = useState(() => getMutePref())
  const [retry, setRetry] = useState<RetryState | null>(null)
  const [toast, setToast] = useState<string | null>(null)

  useEffect(() => {
    if (lastStreamedMove) {
      dispatch({ type: 'SET_MAIN_MOVE', ply: lastStreamedMove.ply, data: lastStreamedMove.move })
    }
  }, [lastStreamedMove])

  useEffect(() => {
    if (!streamProgress && data.moves.length > 0) {
      dispatch({ type: 'SYNC_MAIN_MOVES', moves: data.moves })
    }
  }, [streamProgress, data.moves])

  useEffect(() => {
    if (!streamProgress) {
      setLastSession({ result: data, tree })
    }
  }, [data, tree, streamProgress])

  const curNode = tree.nodes[tree.curId] ?? tree.nodes[tree.rootId]
  const curPly = curNode.isMain
    ? (curNode.data?.ply ?? (parseInt(curNode.id.slice(1), 10) || 0))
    : (tree.nodes[tree.lastMainId]?.data?.ply ?? (parseInt(tree.lastMainId.slice(1), 10) || 0))

  const currentEval = useMemo(() => {
    if (liveOn && liveInfo && liveInfo.fen === curNode.fen && liveInfo.lines[0]?.eval) {
      return liveInfo.lines[0].eval
    }
    if (curNode.data?.eval) return curNode.data.eval
    return data.start_eval
  }, [liveOn, liveInfo, curNode, data.start_eval])

  const mistakePlies = useMemo(
    () => data.moves.filter((m) => LABELS[m.cls].isMistake).map((m) => m.ply),
    [data.moves]
  )

  const goPrev = useCallback(() => {
    setRetry(null)
    if (onlyMistakes && curNode.isMain) {
      const prev = [...mistakePlies].reverse().find((p) => p < curPly)
      dispatch({ type: 'JUMP_PLY', ply: prev ?? 0 })
    } else {
      dispatch({ type: 'PREV' })
    }
  }, [onlyMistakes, curNode.isMain, mistakePlies, curPly])

  const goNext = useCallback(() => {
    setRetry(null)
    if (onlyMistakes && curNode.isMain) {
      const next = mistakePlies.find((p) => p > curPly)
      if (next !== undefined) dispatch({ type: 'JUMP_PLY', ply: next })
    } else {
      dispatch({ type: 'NEXT' })
    }
  }, [onlyMistakes, curNode.isMain, mistakePlies, curPly])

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
      } else if (e.key === 'ArrowUp' || e.key === 'Home') {
        e.preventDefault()
        setRetry(null)
        dispatch({ type: 'START' })
      } else if (e.key === 'ArrowDown' || e.key === 'End') {
        e.preventDefault()
        setRetry(null)
        dispatch({ type: 'END' })
      } else if (e.key === 'f' || e.key === 'F') {
        setOrientation((o) => (o === 'white' ? 'black' : 'white'))
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [goPrev, goNext])

  const handlePlayMove = useCallback(
    async (from: string, to: string, promotion?: string) => {
      const c = new Chess()
      try {
        c.load(curNode.fen)
      } catch {
        return
      }
      const fenBefore = curNode.fen
      const moverElo = c.turn() === 'w' ? (data.white.elo ?? 1500) : (data.black.elo ?? 1500)
      let move
      try {
        move = c.move({ from, to, promotion: promotion as 'q' | 'r' | 'b' | 'n' | undefined })
      } catch {
        return
      }
      if (!move) return

      const uci = move.from + move.to + (move.promotion ?? '')
      const isCapture = Boolean(move.captured)
      playMoveSound(isCapture, muted)

      const existingId = curNode.children.find((cid) => tree.nodes[cid]?.uci === uci)
      if (existingId) {
        dispatch({ type: 'SELECT', id: existingId })
        const existingData = tree.nodes[existingId]?.data
        if (retry && existingData) {
          setRetry(
            GOOD_RETRY.has(existingData.cls)
              ? { ...retry, status: 'correct' }
              : { ...retry, status: 'wrong', lastCls: existingData.cls }
          )
        }
        return
      }

      const newId = `v${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`
      dispatch({ type: 'PLAY_MOVE', id: newId, fen: c.fen(), san: move.san, uci })

      try {
        const res = await fetch(`${API_BASE}/move`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            fen_before: fenBefore,
            uci,
            elo: moverElo,
            prev_uci: curNode.uci,
            prev_cls: curNode.data?.cls ?? null,
            depth,
          }),
        })
        if (!res.ok) {
          const err = await res.json().catch(() => ({}))
          throw new Error(err.detail || `HTTP ${res.status}`)
        }
        const graded = (await res.json()) as MoveReview
        dispatch({ type: 'SET_DATA', id: newId, data: graded })
        if (retry) {
          setRetry(
            GOOD_RETRY.has(graded.cls)
              ? { ...retry, status: 'correct' }
              : { ...retry, status: 'wrong', lastCls: graded.cls }
          )
        }
      } catch (e) {
        dispatch({ type: 'CLEAR_PENDING', id: newId })
        setToast(e instanceof Error ? e.message : 'Failed to analyse move')
      }
    },
    [curNode, data.white.elo, data.black.elo, depth, muted, tree.nodes, retry]
  )

  const playPvFrom = useCallback(
    async (startId: string, pvSan: string[], upToIndex: number) => {
      const startNode = tree.nodes[startId]
      if (!startNode) return
      setRetry(null)

      const c = new Chess()
      try {
        c.load(startNode.fen)
      } catch {
        return
      }

      const startFen = startNode.fen
      const startElo = c.turn() === 'w' ? (data.white.elo ?? 1500) : (data.black.elo ?? 1500)
      const ucis: string[] = []
      const steps: { id: string; fen: string; san: string; uci: string }[] = []

      dispatch({ type: 'SELECT', id: startId })
      let curCheckId: string | null = startId

      for (const san of pvSan.slice(0, upToIndex + 1)) {
        let mv
        try {
          mv = c.move(san)
        } catch {
          break
        }
        if (!mv) break
        const uci = mv.from + mv.to + (mv.promotion ?? '')
        ucis.push(uci)
        const existingId: string | undefined = curCheckId
          ? tree.nodes[curCheckId]?.children.find((cid) => tree.nodes[cid]?.uci === uci)
          : undefined

        const id = existingId ?? `v${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`
        dispatch({ type: 'PLAY_MOVE', id, fen: c.fen(), san: mv.san, uci })
        steps.push({ id, fen: c.fen(), san: mv.san, uci })
        curCheckId = existingId ?? null
      }

      if (ucis.length === 0) return

      try {
        const res = await fetch(`${API_BASE}/line`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            fen_before: startFen,
            moves: ucis,
            elo: startElo,
            depth,
          }),
        })
        if (!res.ok) return
        const gradedList = (await res.json()) as MoveReview[]
        gradedList.forEach((g, i) => {
          if (steps[i]) {
            dispatch({ type: 'SET_DATA', id: steps[i].id, data: g })
          }
        })
      } catch {
        steps.forEach((s) => dispatch({ type: 'CLEAR_PENDING', id: s.id }))
      }
    },
    [tree.nodes, data.white.elo, data.black.elo, depth]
  )

  const handleStartRetry = useCallback(() => {
    if (!curNode.parentId || !curNode.data) return
    const targetId = curNode.id
    const bestUci = curNode.data.best_uci
    dispatch({ type: 'SELECT', id: curNode.parentId })
    setRetry({ targetNodeId: targetId, bestUci, status: 'prompt' })
  }, [curNode])

  const visibleCounts = useMemo(
    () =>
      LABEL_ORDER.filter(
        (k) => data.white.counts[k] > 0 || data.black.counts[k] > 0 || k === 'brilliant' || k === 'blunder'
      ),
    [data]
  )

  return (
    <div className="min-h-screen min-[960px]:h-screen flex flex-col min-[960px]:overflow-hidden">
      <header className="border-b border-[var(--border)] bg-[var(--surface)] shrink-0">
        <div className="w-full px-4 sm:px-6 lg:px-8 h-12 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={onBack}
              className="px-2.5 py-1 text-xs font-medium rounded-[6px] border border-[var(--border)] bg-[var(--surface-2)] text-[var(--text)] hover:border-[var(--muted)]"
            >
              Back
            </button>
            <span className="text-sm font-medium truncate">
              {data.white.name} vs {data.black.name}
            </span>
            {data.opening && (
              <span className="hidden md:inline text-xs text-[var(--muted)] truncate">
                {data.opening.eco} {data.opening.name}
              </span>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <span className="hidden sm:inline text-xs text-[var(--muted)]">
              {data.engine}
            </span>
            <div
              title="Depth for future move & game reviews"
              className="flex items-center gap-0.5 rounded-[6px] border border-[var(--border)] bg-[var(--bg)] p-0.5"
            >
              <span className="px-1.5 text-[11px] text-[var(--muted)]">Depth</span>
              {DEPTHS.map((d) => (
                <button
                  key={d.value}
                  type="button"
                  onClick={() => onDepthChange(d.value)}
                  className={`px-2 py-0.5 text-[11px] font-medium rounded-[4px] tabular-nums transition-colors ${
                    depth === d.value
                      ? 'bg-[var(--accent)] text-[var(--accent-fg)]'
                      : 'text-[var(--muted)] hover:text-[var(--text)]'
                  }`}
                >
                  {d.label}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => {
                const next = !muted
                setMuted(next)
                setMutePref(next)
              }}
              className="px-2.5 py-1 text-xs font-medium rounded-[6px] border border-[var(--border)] bg-[var(--surface-2)] text-[var(--text)] hover:border-[var(--muted)]"
            >
              {muted ? 'Muted' : 'Sound'}
            </button>
            <button
              type="button"
              onClick={onToggleTheme}
              className="px-2.5 py-1 text-xs font-medium rounded-[6px] border border-[var(--border)] bg-[var(--surface-2)] text-[var(--text)] hover:border-[var(--muted)]"
            >
              {theme === 'dark' ? 'Light' : 'Dark'}
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 w-full px-4 sm:px-6 lg:px-8 py-4 min-[960px]:min-h-0">
        <div className="grid grid-cols-1 min-[960px]:grid-cols-[auto_minmax(360px,1fr)] gap-5 lg:gap-7 items-stretch min-[960px]:h-full">
          {/* Left column: Eval bar + Board + Controls */}
          <div className="flex flex-col justify-between gap-3 w-full min-[960px]:w-[min(56vw,calc(100vh-195px),760px)] mx-auto min-[960px]:mx-0">
            <Board
              node={curNode}
              orientation={orientation}
              white={data.white}
              black={data.black}
              showBestArrow={!retry}
              hintArrowUci={retry?.showHint ? retry.bestUci : null}
              onPlayMove={handlePlayMove}
              evalBar={<EvalBar evalScore={currentEval} orientation={orientation} />}
            />

            <div className="flex flex-wrap items-center justify-between gap-2 w-full">
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => {
                    setRetry(null)
                    dispatch({ type: 'START' })
                  }}
                  disabled={!curNode.parentId}
                  title="Start (Up Arrow)"
                  className="px-2.5 py-1.5 text-xs font-mono rounded-[6px] border border-[var(--border)] bg-[var(--surface)] hover:bg-[var(--surface-2)]"
                >
                  |&lt;
                </button>
                <button
                  type="button"
                  onClick={goPrev}
                  disabled={!curNode.parentId}
                  title="Previous (Left Arrow)"
                  className="px-3 py-1.5 text-xs font-mono rounded-[6px] border border-[var(--border)] bg-[var(--surface)] hover:bg-[var(--surface-2)]"
                >
                  &lt;
                </button>
                <button
                  type="button"
                  onClick={goNext}
                  disabled={curNode.children.length === 0}
                  title="Next (Right Arrow)"
                  className="px-3 py-1.5 text-xs font-mono rounded-[6px] border border-[var(--border)] bg-[var(--surface)] hover:bg-[var(--surface-2)]"
                >
                  &gt;
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setRetry(null)
                    dispatch({ type: 'END' })
                  }}
                  disabled={curNode.children.length === 0}
                  title="End (Down Arrow)"
                  className="px-2.5 py-1.5 text-xs font-mono rounded-[6px] border border-[var(--border)] bg-[var(--surface)] hover:bg-[var(--surface-2)]"
                >
                  &gt;|
                </button>

                {!curNode.isMain && (
                  <button
                    type="button"
                    onClick={() => {
                      setRetry(null)
                      dispatch({ type: 'BACK_TO_GAME' })
                    }}
                    className="ml-1 px-2.5 py-1.5 text-xs font-medium rounded-[6px] bg-[var(--accent)] text-[var(--accent-fg)] hover:opacity-90"
                  >
                    Back to game
                  </button>
                )}
              </div>

              <div className="flex items-center gap-2.5">
                <label className="flex items-center gap-1.5 text-xs text-[var(--muted)] cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={onlyMistakes}
                    onChange={(e) => setOnlyMistakes(e.target.checked)}
                    className="accent-[var(--accent)]"
                  />
                  Mistakes ({mistakePlies.length})
                </label>
                <button
                  type="button"
                  onClick={() => setOrientation((o) => (o === 'white' ? 'black' : 'white'))}
                  title="Flip board (F)"
                  className="px-2.5 py-1.5 text-xs rounded-[6px] border border-[var(--border)] bg-[var(--surface)] hover:bg-[var(--surface-2)]"
                >
                  Flip
                </button>
              </div>
            </div>
          </div>

          {/* Right panel: Progress (if streaming), CoachLine, EngineLines, MoveList, EvalGraph, Counts */}
          <div className="flex flex-col gap-3 min-w-0 min-[960px]:h-full min-[960px]:min-h-0 min-[960px]:overflow-y-auto pr-0.5">
            {streamProgress ? (
              <div className="rounded-[8px] border border-[var(--border)] bg-[var(--surface)] px-3.5 py-2 space-y-1.5">
                <div className="flex items-center justify-between text-xs gap-2">
                  <span className="font-medium">
                    Analysing {streamProgress.done}/{streamProgress.total}
                  </span>
                  <div className="flex items-center gap-2.5">
                    <span className="text-[var(--muted)] tabular-nums">
                      {streamProgress.total > 0
                        ? `${Math.round((streamProgress.done / streamProgress.total) * 100)}%`
                        : '0%'}
                    </span>
                    {onStopReview && (
                      <button
                        type="button"
                        onClick={onStopReview}
                        className="px-2 py-0.5 rounded-[5px] border border-[var(--border)] bg-[var(--surface-2)] text-[var(--text)] hover:border-[#ee6b55] hover:text-[#ee6b55] transition-colors"
                      >
                        Stop
                      </button>
                    )}
                  </div>
                </div>
                <div className="w-full h-1 rounded-full bg-[var(--surface-2)] overflow-hidden">
                  <div
                    className="h-full bg-[var(--accent)] transition-[width] duration-200 ease-out"
                    style={{
                      width: `${
                        streamProgress.total > 0
                          ? Math.round((streamProgress.done / streamProgress.total) * 100)
                          : 0
                      }%`,
                    }}
                  />
                </div>
              </div>
            ) : data.partial && onResumeReview ? (
              <div className="rounded-[8px] border border-[var(--border)] bg-[var(--surface)] px-3.5 py-2 flex items-center justify-between text-xs">
                <span className="text-[var(--muted)]">
                  Partially reviewed ({data.moves.length}/{data.totalMoves ?? '?'})
                </span>
                <button
                  type="button"
                  onClick={onResumeReview}
                  className="px-2.5 py-1 rounded-[6px] bg-[var(--accent)] text-[var(--accent-fg)] font-medium hover:opacity-90"
                >
                  Finish review
                </button>
              </div>
            ) : null}

            <CoachLine
              node={curNode}
              retry={retry}
              onStartRetry={handleStartRetry}
              onShowHint={() => retry && setRetry({ ...retry, showHint: true })}
              onCancelRetry={() => setRetry(null)}
              onPlayPv={(pv, idx) => curNode.parentId && playPvFrom(curNode.parentId, pv, idx)}
            />

            <EngineLines
              fen={curNode.fen}
              enabled={liveOn}
              onToggle={() => {
                const next = !liveOn
                setLiveOn(next)
                setLiveEnginePref(next)
              }}
              onLiveEval={setLiveInfo}
              onPlayPv={(pv, idx) => playPvFrom(curNode.id, pv, idx)}
              onError={setToast}
            />

            <MoveList
              nodes={tree.nodes}
              rootId={tree.rootId}
              curId={tree.curId}
              onlyMistakes={onlyMistakes}
              onSelect={(id) => {
                setRetry(null)
                dispatch({ type: 'SELECT', id })
              }}
              onDelete={(id) => {
                setRetry(null)
                dispatch({ type: 'DELETE_NODE', id })
              }}
            />

            <EvalGraph
              graph={data.graph}
              ply={curPly}
              onSelectPly={(p) => {
                setRetry(null)
                dispatch({ type: 'JUMP_PLY', ply: p })
              }}
            />

            <div className="rounded-[8px] border border-[var(--border)] bg-[var(--surface)] overflow-hidden">
              <div className="grid grid-cols-[1fr_52px_52px] px-3 py-1.5 border-b border-[var(--border)] text-[11px] font-medium text-[var(--muted)]">
                <span>Move quality</span>
                <span className="text-right">White</span>
                <span className="text-right">Black</span>
              </div>
              <div className="divide-y divide-[var(--border)]/40 text-xs">
                {visibleCounts.map((k) => (
                  <div key={k} className="grid grid-cols-[1fr_52px_52px] items-center px-3 py-1">
                    <div className="flex items-center gap-2">
                      <LabelBadge cls={k} size="sm" />
                      <span>{LABELS[k].label}</span>
                    </div>
                    <span className="text-right tabular-nums">{data.white.counts[k]}</span>
                    <span className="text-right tabular-nums">{data.black.counts[k]}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      </main>

      <Toast message={toast} onClose={() => setToast(null)} />
    </div>
  )
}
