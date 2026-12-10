import { useCallback, useEffect, useState } from 'react'
import { Analysing } from './components/Analysing'
import { Home } from './components/Home'
import { Review } from './components/Review'
import operaSample from './data/opera.json'
import { getCachedReview, getLastSession, setCachedReview, setLastSession } from './lib/cache'
import type { TreeState } from './lib/tree'
import type { DepthOption, ReviewResult } from './types'

type Screen = 'home' | 'analysing' | 'review'

export default function App() {
  const [initial] = useState(() => getLastSession())
  const [screen, setScreen] = useState<Screen>(() => (initial ? 'review' : 'home'))
  const [depth, setDepth] = useState<DepthOption>(18)
  const [pendingPgn, setPendingPgn] = useState('')
  const [result, setResult] = useState<ReviewResult | null>(() => initial?.result ?? null)
  const [savedTree, setSavedTree] = useState<TreeState | null>(() => initial?.tree ?? null)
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

  const toggleTheme = useCallback(() => {
    setTheme((t) => (t === 'dark' ? 'light' : 'dark'))
  }, [])

  const startReview = useCallback((pgn: string, d: DepthOption) => {
    setError(null)
    setSavedTree(null)
    const cached = getCachedReview(pgn, d)
    if (cached) {
      setResult(cached)
      setScreen('review')
      return
    }
    setPendingPgn(pgn)
    setDepth(d)
    setScreen('analysing')
  }, [])

  const handleDone = useCallback(
    (data: ReviewResult) => {
      setCachedReview(pendingPgn, depth, data)
      setSavedTree(null)
      setResult(data)
      setScreen('review')
    },
    [pendingPgn, depth]
  )

  const handleAnalysisError = useCallback((msg: string) => {
    setError(msg)
    setScreen('home')
  }, [])

  const handleLoadSample = useCallback(() => {
    setError(null)
    setSavedTree(null)
    setResult(operaSample as ReviewResult)
    setScreen('review')
  }, [])

  const handleBack = useCallback(() => {
    setLastSession(null)
    setSavedTree(null)
    setScreen('home')
  }, [])

  if (screen === 'analysing') {
    return (
      <Analysing
        pgn={pendingPgn}
        depth={depth}
        onDone={handleDone}
        onError={handleAnalysisError}
        onCancel={() => setScreen('home')}
      />
    )
  }

  if (screen === 'review' && result) {
    return (
      <Review
        data={result}
        savedTree={savedTree}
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
