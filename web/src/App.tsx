import { useCallback, useEffect, useState } from 'react'
import { Home } from './components/Home'
import { Review } from './components/Review'
import { WS_BASE } from './config'
import operaSample from './data/opera.json'
import {
  getCachedReview,
  getDepthPref,
  getLastSession,
  setCachedReview,
  setDepthPref,
  setLastSession,
} from './lib/cache'
import { buildSkeletonFromPgn } from './lib/pgn'
import type { TreeState } from './lib/tree'
import type { DepthOption, EvalScore, MoveReview, OpeningInfo, ReviewResult } from './types'

type Screen = 'home' | 'review'

type StreamMsg =
  | { type: 'start'; engine: string; start_eval: EvalScore; graph_point: number; done: number; total: number }
  | { type: 'move'; index: number; move: MoveReview; opening: OpeningInfo | null; graph_point: number; done: number; total: number }
  | { type: 'progress'; done: number; total: number }
  | { type: 'result'; data: ReviewResult }
  | { type: 'error'; msg: string }

export default function App() {
  const [initial] = useState(() => getLastSession())
  const [screen, setScreen] = useState<Screen>(() => (initial ? 'review' : 'home'))
  const [depth, setDepthState] = useState<DepthOption>(() => getDepthPref())
  const setDepth = useCallback((d: DepthOption) => {
    setDepthState(d)
    setDepthPref(d)
  }, [])
  const [pendingPgn, setPendingPgn] = useState(() => initial?.result?.pgn ?? '')
  const [result, setResult] = useState<ReviewResult | null>(() => initial?.result ?? null)
  const [savedTree, setSavedTree] = useState<TreeState | null>(() => initial?.tree ?? null)
  const [streamJob, setStreamJob] = useState<{
    pgn: string
    depth: DepthOption
    existing_moves?: MoveReview[]
    existing_graph?: number[]
    start_eval?: EvalScore
  } | null>(null)
  const [streamProgress, setStreamProgress] = useState<{ done: number; total: number } | null>(null)
  const [lastStreamedMove, setLastStreamedMove] = useState<{ ply: number; move: MoveReview } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [theme, setTheme] = useState<'dark' | 'light'>(() => {
    try {
      return localStorage.getItem('chess_review_theme') === 'light' ? 'light' : 'dark'
    } catch {
      return 'dark'
    }
  })

  useEffect(() => {
    document.documentElement.classList.toggle('light', theme === 'light')
    try {
      localStorage.setItem('chess_review_theme', theme)
    } catch {
      // ignore
    }
  }, [theme])

  useEffect(() => {
    if (!streamJob) return
    let cancelled = false
    let finished = false
    const ws = new WebSocket(`${WS_BASE}/ws/review`)

    const closeWs = () => {
      cancelled = true
      if (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING) {
        ws.close()
      }
    }
    window.addEventListener('beforeunload', closeWs)

    ws.onopen = () => {
      if (cancelled) {
        ws.close()
        return
      }
      ws.send(JSON.stringify(streamJob))
    }

    ws.onmessage = (ev) => {
      if (cancelled) return
      try {
        const msg = JSON.parse(ev.data) as StreamMsg
        if (msg.type === 'start') {
          setStreamProgress({ done: msg.done, total: msg.total })
          setResult((prev) =>
            prev
              ? {
                  ...prev,
                  engine: msg.engine,
                  start_eval: msg.start_eval,
                  graph: prev.moves.length > 0 ? prev.graph : [msg.graph_point],
                }
              : prev
          )
        } else if (msg.type === 'move') {
          setStreamProgress({ done: msg.done, total: msg.total })
          setLastStreamedMove({ ply: msg.move.ply, move: msg.move })
          setResult((prev) => {
            if (!prev) return prev
            const side = msg.move.color
            const nextSide = {
              ...prev[side],
              counts: {
                ...prev[side].counts,
                [msg.move.cls]: (prev[side].counts[msg.move.cls] ?? 0) + 1,
              },
            }
            const next: ReviewResult = {
              ...prev,
              partial: true,
              opening: msg.opening ?? prev.opening,
              [side]: nextSide,
              graph: [...prev.graph, msg.graph_point],
              moves: [...prev.moves, msg.move],
            }
            setCachedReview(streamJob.pgn, streamJob.depth, next)
            return next
          })
        } else if (msg.type === 'progress') {
          setStreamProgress({ done: msg.done, total: msg.total })
        } else if (msg.type === 'result') {
          finished = true
          ws.close()
          const full: ReviewResult = {
            ...msg.data,
            pgn: streamJob.pgn,
            partial: false,
            totalMoves: msg.data.moves.length,
          }
          setCachedReview(streamJob.pgn, streamJob.depth, full)
          setResult(full)
          setStreamProgress(null)
          setStreamJob(null)
        } else if (msg.type === 'error') {
          finished = true
          ws.close()
          setStreamProgress(null)
          setStreamJob(null)
          setError(msg.msg || 'Analysis failed.')
          setScreen('home')
        }
      } catch {
        finished = true
        ws.close()
        setStreamProgress(null)
        setStreamJob(null)
        setError('Received invalid response from server.')
        setScreen('home')
      }
    }

    ws.onerror = () => {
      if (cancelled || finished) return
      finished = true
      setStreamProgress(null)
      setStreamJob(null)
      setError('WebSocket connection error. Is the backend running on port 8000?')
      setScreen('home')
    }

    ws.onclose = () => {
      if (cancelled || finished) return
      finished = true
      setStreamProgress(null)
      setStreamJob(null)
      setError('WebSocket connection dropped before analysis finished.')
      setScreen('home')
    }

    return () => {
      window.removeEventListener('beforeunload', closeWs)
      closeWs()
    }
  }, [streamJob])

  const toggleTheme = useCallback(() => {
    setTheme((t) => (t === 'dark' ? 'light' : 'dark'))
  }, [])

  const startReview = useCallback((pgn: string, d: DepthOption, resume = false) => {
    setError(null)
    setLastStreamedMove(null)
    setPendingPgn(pgn)
    setDepth(d)

    const cached = getCachedReview(pgn, d)
    if (cached && !cached.partial) {
      setSavedTree(null)
      setStreamJob(null)
      setStreamProgress(null)
      setResult({ ...cached, pgn })
      setScreen('review')
      return
    }
    if (cached && cached.partial && cached.moves.length > 0) {
      const { result: partialRes, tree: partialTree } = buildSkeletonFromPgn(pgn, d, cached, resume)
      const total = Object.keys(partialTree.nodes).length
      setSavedTree(partialTree)
      setResult({ ...partialRes, pgn })
      if (resume) {
        setStreamProgress({ done: Math.min(total, cached.moves.length + 1), total })
        setStreamJob({
          pgn,
          depth: d,
          existing_moves: cached.moves,
          existing_graph: cached.graph,
          start_eval: cached.start_eval,
        })
      } else {
        setStreamJob(null)
        setStreamProgress(null)
      }
      setScreen('review')
      return
    }

    const { result: skeleton, tree: skeletonTree } = buildSkeletonFromPgn(pgn, d, null, true)
    const total = Object.keys(skeletonTree.nodes).length
    setSavedTree(skeletonTree)
    setResult({ ...skeleton, pgn })
    setStreamProgress({ done: 0, total })
    setStreamJob({ pgn, depth: d })
    setScreen('review')
  }, [setDepth])

  const handleLoadSample = useCallback(() => {
    setError(null)
    setStreamJob(null)
    setStreamProgress(null)
    setSavedTree(null)
    setResult(operaSample as ReviewResult)
    setScreen('review')
  }, [])

  const handleStopReview = useCallback(() => {
    setStreamJob(null)
    setStreamProgress(null)
  }, [])

  const handleBack = useCallback(() => {
    setStreamJob(null)
    setStreamProgress(null)
    setLastSession(null)
    setSavedTree(null)
    setScreen('home')
  }, [])

  if (screen === 'review' && result) {
    const activePgn = pendingPgn || result.pgn || ''
    return (
      <Review
        data={result}
        savedTree={savedTree}
        depth={depth}
        onDepthChange={setDepth}
        streamProgress={streamProgress}
        lastStreamedMove={lastStreamedMove}
        onResumeReview={activePgn ? () => startReview(activePgn, depth, true) : undefined}
        onStopReview={streamProgress ? handleStopReview : undefined}
        onBack={handleBack}
        theme={theme}
        onToggleTheme={toggleTheme}
      />
    )
  }

  return (
    <Home
      pgn={pendingPgn}
      onPgnChange={setPendingPgn}
      depth={depth}
      onDepthChange={setDepth}
      onStartReview={(p, d) => startReview(p, d, false)}
      onLoadSample={handleLoadSample}
      error={error}
      onClearError={() => setError(null)}
      theme={theme}
      onToggleTheme={toggleTheme}
    />
  )
}
