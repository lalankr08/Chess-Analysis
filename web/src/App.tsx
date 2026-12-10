import { useCallback, useEffect, useState } from 'react'
import { Home } from './components/Home'
import { Review } from './components/Review'
import { WS_BASE } from './config'
import operaSample from './data/opera.json'
import { getCachedReview, getLastSession, setCachedReview, setLastSession } from './lib/cache'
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
  const [depth, setDepth] = useState<DepthOption>(18)
  const [pendingPgn, setPendingPgn] = useState('')
  const [result, setResult] = useState<ReviewResult | null>(() => initial?.result ?? null)
  const [savedTree, setSavedTree] = useState<TreeState | null>(() => initial?.tree ?? null)
  const [streamJob, setStreamJob] = useState<{ pgn: string; depth: DepthOption } | null>(null)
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
                  graph: [msg.graph_point],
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
            return {
              ...prev,
              opening: msg.opening ?? prev.opening,
              [side]: nextSide,
              graph: [...prev.graph, msg.graph_point],
              moves: [...prev.moves, msg.move],
            }
          })
        } else if (msg.type === 'progress') {
          setStreamProgress({ done: msg.done, total: msg.total })
        } else if (msg.type === 'result') {
          finished = true
          ws.close()
          setCachedReview(streamJob.pgn, streamJob.depth, msg.data)
          setResult(msg.data)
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
      cancelled = true
      if (ws.readyState === WebSocket.OPEN) {
        ws.close()
      }
    }
  }, [streamJob])

  const toggleTheme = useCallback(() => {
    setTheme((t) => (t === 'dark' ? 'light' : 'dark'))
  }, [])

  const startReview = useCallback((pgn: string, d: DepthOption) => {
    setError(null)
    setLastStreamedMove(null)
    const cached = getCachedReview(pgn, d)
    if (cached) {
      setSavedTree(null)
      setStreamJob(null)
      setStreamProgress(null)
      setResult(cached)
      setScreen('review')
      return
    }
    const { result: skeleton, tree: skeletonTree } = buildSkeletonFromPgn(pgn, d)
    const total = Object.keys(skeletonTree.nodes).length
    setPendingPgn(pgn)
    setDepth(d)
    setSavedTree(skeletonTree)
    setResult(skeleton)
    setStreamProgress({ done: 0, total })
    setStreamJob({ pgn, depth: d })
    setScreen('review')
  }, [])

  const handleLoadSample = useCallback(() => {
    setError(null)
    setStreamJob(null)
    setStreamProgress(null)
    setSavedTree(null)
    setResult(operaSample as ReviewResult)
    setScreen('review')
  }, [])

  const handleBack = useCallback(() => {
    setStreamJob(null)
    setStreamProgress(null)
    setLastSession(null)
    setSavedTree(null)
    setScreen('home')
  }, [])

  if (screen === 'review' && result) {
    return (
      <Review
        data={result}
        savedTree={savedTree}
        streamProgress={streamProgress}
        lastStreamedMove={lastStreamedMove}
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
      onStartReview={startReview}
      onLoadSample={handleLoadSample}
      error={error}
      onClearError={() => setError(null)}
      theme={theme}
      onToggleTheme={toggleTheme}
    />
  )
}
