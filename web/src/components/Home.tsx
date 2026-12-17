import { useCallback, useEffect, useState } from 'react'
import { Chess } from 'chess.js'
import { API_BASE } from '../config'
import { getAnyCachedReview, getUsernamePref, setUsernamePref } from '../lib/cache'
import type { ChesscomGame, DepthOption, HealthStatus } from '../types'

interface Props {
  pgn: string
  onPgnChange: (pgn: string) => void
  depth: DepthOption
  onDepthChange: (d: DepthOption) => void
  onStartReview: (pgn: string, depth: DepthOption) => void
  onLoadSample: () => void
  error: string | null
  onClearError: () => void
  theme: 'dark' | 'light'
  onToggleTheme: () => void
}

const DEPTHS: { value: DepthOption; label: string }[] = [
  { value: 14, label: 'Fast (14)' },
  { value: 18, label: 'Normal (18)' },
  { value: 22, label: 'Deep (22)' },
]

const DRAW_RESULTS = new Set([
  'agreed',
  'repetition',
  'stalemate',
  'insufficient',
  '50move',
  'timevsinsufficient',
])

function outcomeFor(res: string): 'win' | 'draw' | 'loss' {
  if (res === 'win') return 'win'
  if (DRAW_RESULTS.has(res)) return 'draw'
  return 'loss'
}

function TimeIcon({ timeClass }: { timeClass: string }) {
  if (timeClass === 'blitz') {
    return (
      <svg width="14" height="14" viewBox="0 0 24 24" fill="#f7c045" aria-hidden="true">
        <path d="M13 2L4 14h6l-1 8 9-12h-6l1-8z" />
      </svg>
    )
  }
  if (timeClass === 'bullet') {
    return (
      <svg width="14" height="14" viewBox="0 0 24 24" fill="#e58f2a" aria-hidden="true">
        <path d="M5 12h9l5-3-5-3H5v6zm0 4h11l4 2-4 2H5v-4z" />
      </svg>
    )
  }
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#81b64c" strokeWidth="2.2" aria-hidden="true">
      <circle cx="12" cy="13" r="8" />
      <path d="M12 9v4l2.5 1.5M9.5 3h5" strokeLinecap="round" />
    </svg>
  )
}

export function Home({
  pgn,
  onPgnChange,
  depth,
  onDepthChange,
  onStartReview,
  onLoadSample,
  error,
  onClearError,
  theme,
  onToggleTheme,
}: Props) {
  const [localErr, setLocalErr] = useState<string | null>(null)
  const [health, setHealth] = useState<HealthStatus | null>(null)
  const [healthErr, setHealthErr] = useState<string | null>(null)
  const [backendBusy, setBackendBusy] = useState<'restart' | 'stop' | null>(null)

  const [username, setUsername] = useState(() => getUsernamePref())
  const [activeUser, setActiveUser] = useState(() => getUsernamePref())
  const [games, setGames] = useState<ChesscomGame[]>([])
  const [loadingGames, setLoadingGames] = useState(false)
  const [gamesErr, setGamesErr] = useState<string | null>(null)

  const checkHealth = useCallback(async () => {
    try {
      const r = await fetch(`${API_BASE}/health`)
      if (!r.ok) throw new Error(`HTTP ${r.status}`)
      const data = (await r.json()) as HealthStatus
      setHealth(data)
      if (!data.found) {
        setHealthErr(
          `Stockfish executable not found (${data.engine}). Set STOCKFISH_PATH and restart the backend.`
        )
      } else {
        setHealthErr(null)
      }
    } catch {
      setHealth(null)
      setHealthErr(
        `Cannot reach backend at ${API_BASE}. Start it with: uv run uvicorn server:app --reload`
      )
    }
  }, [])

  useEffect(() => {
    let active = true
    fetch(`${API_BASE}/health`)
      .then((r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`)
        return r.json() as Promise<HealthStatus>
      })
      .then((data) => {
        if (!active) return
        setHealth(data)
        if (!data.found) {
          setHealthErr(
            `Stockfish executable not found (${data.engine}). Set STOCKFISH_PATH and restart the backend.`
          )
        } else {
          setHealthErr(null)
        }
      })
      .catch(() => {
        if (!active) return
        setHealth(null)
        setHealthErr(
          `Cannot reach backend at ${API_BASE}. Start it with: uv run uvicorn server:app --reload`
        )
      })
    return () => {
      active = false
    }
  }, [])

  async function handleRestartBackend() {
    setBackendBusy('restart')
    setLocalErr(null)
    try {
      const r = await fetch(`${API_BASE}/backend/restart`, { method: 'POST' })
      if (!r.ok) throw new Error(`HTTP ${r.status}`)
      const data = (await r.json()) as HealthStatus
      setHealth(data)
      setHealthErr(
        data.found
          ? null
          : `Stockfish executable not found (${data.engine}). Set STOCKFISH_PATH and restart the backend.`
      )
    } catch {
      setHealth(null)
      setHealthErr(`Cannot reach backend at ${API_BASE}.`)
    } finally {
      setBackendBusy(null)
    }
  }

  async function handleStopBackend() {
    setBackendBusy('stop')
    setLocalErr(null)
    try {
      await fetch(`${API_BASE}/backend/stop`, { method: 'POST' })
    } catch {
      // ignore if connection closes immediately
    } finally {
      setHealth(null)
      setHealthErr(`Backend stopped (${API_BASE}).`)
      setBackendBusy(null)
    }
  }

  const fetchGamesFor = useCallback(async (user: string) => {
    const trimmed = user.trim()
    if (!trimmed) return
    setLoadingGames(true)
    setGamesErr(null)
    setActiveUser(trimmed)
    try {
      const r = await fetch(`${API_BASE}/chesscom/${encodeURIComponent(trimmed)}/games?limit=10`)
      if (r.status === 404) {
        setGames([])
        setGamesErr(`Chess.com user "${trimmed}" not found.`)
        return
      }
      if (!r.ok) {
        setGames([])
        setGamesErr(`Failed to fetch games (HTTP ${r.status}).`)
        return
      }
      const data = (await r.json()) as ChesscomGame[]
      if (data.length === 0) {
        setGamesErr(`No recent games with PGN found for "${trimmed}".`)
      }
      setGames(data)
    } catch {
      setGamesErr('Could not reach backend to fetch Chess.com games.')
    } finally {
      setLoadingGames(false)
    }
  }, [])

  useEffect(() => {
    const saved = getUsernamePref()
    if (saved) {
      fetchGamesFor(saved)
    }
  }, [fetchGamesFor])

  function handleReviewPgn(e: React.FormEvent) {
    e.preventDefault()
    setLocalErr(null)
    onClearError()
    const trimmed = pgn.trim()
    if (!trimmed) {
      setLocalErr('Paste a PGN first.')
      return
    }
    try {
      const c = new Chess()
      c.loadPgn(trimmed)
      if (c.history().length === 0) {
        setLocalErr('PGN has no moves.')
        return
      }
    } catch {
      setLocalErr('Invalid PGN. Check the moves and headers and try again.')
      return
    }
    onStartReview(trimmed, depth)
  }

  function handleFetchGames(e: React.FormEvent) {
    e.preventDefault()
    const trimmed = username.trim()
    if (!trimmed) return
    setUsernamePref(trimmed)
    fetchGamesFor(trimmed)
  }

  const shownErr = localErr || error

  return (
    <div className="min-h-screen flex flex-col">
      <header className="border-b border-[var(--border)] bg-[var(--surface)]">
        <div className="w-full px-4 sm:px-6 lg:px-8 h-14 flex items-center justify-between">
          <div className="flex items-center gap-2.5 flex-wrap">
            <span className="font-semibold tracking-tight text-[var(--text)]">Chess Review</span>
            {health?.found ? (
              <span className="text-xs text-[var(--accent)]">Stockfish ready</span>
            ) : (
              <span className="text-xs text-[#ee6b55]">Backend offline</span>
            )}
            <div className="flex items-center gap-1.5 ml-1">
              {health ? (
                <>
                  <button
                    type="button"
                    onClick={handleRestartBackend}
                    disabled={backendBusy !== null}
                    className="px-2.5 py-1 text-xs font-medium rounded-[6px] border border-[var(--border)] bg-[var(--surface-2)] text-[var(--text)] hover:border-[var(--muted)]"
                  >
                    {backendBusy === 'restart' ? 'Restarting...' : 'Restart Backend'}
                  </button>
                  <button
                    type="button"
                    onClick={handleStopBackend}
                    disabled={backendBusy !== null}
                    className="px-2.5 py-1 text-xs font-medium rounded-[6px] border border-[var(--border)] bg-[var(--surface-2)] text-[var(--text)] hover:border-[#ee6b55] hover:text-[#ee6b55]"
                  >
                    {backendBusy === 'stop' ? 'Stopping...' : 'Stop Backend'}
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  onClick={checkHealth}
                  className="px-2.5 py-1 text-xs font-medium rounded-[6px] border border-[var(--border)] bg-[var(--surface-2)] text-[var(--text)] hover:border-[var(--muted)]"
                >
                  Check Backend
                </button>
              )}
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onLoadSample}
              className="px-3 py-1.5 text-xs font-medium rounded-[6px] border border-[var(--border)] bg-[var(--surface-2)] text-[var(--text)] hover:border-[var(--muted)]"
            >
              Load Opera Sample
            </button>
            <button
              type="button"
              onClick={onToggleTheme}
              className="px-3 py-1.5 text-xs font-medium rounded-[6px] border border-[var(--border)] bg-[var(--surface-2)] text-[var(--text)] hover:border-[var(--muted)]"
            >
              {theme === 'dark' ? 'Light' : 'Dark'}
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 w-full px-4 sm:px-6 lg:px-8 py-6 space-y-6 flex flex-col">
        {healthErr && (
          <div className="rounded-[8px] border border-[#ca3431]/50 bg-[#ca3431]/10 px-4 py-3 text-sm text-[var(--text)]">
            <span className="font-medium text-[#ee6b55]">Engine unavailable: </span>
            {healthErr}
          </div>
        )}

        {shownErr && (
          <div className="rounded-[8px] border border-[#ca3431]/50 bg-[#ca3431]/10 px-4 py-3 text-sm text-[var(--text)] flex items-center justify-between gap-4">
            <span>{shownErr}</span>
            <button
              type="button"
              onClick={() => {
                setLocalErr(null)
                onClearError()
              }}
              className="text-xs text-[var(--muted)] hover:text-[var(--text)]"
            >
              Dismiss
            </button>
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-[1fr_1.25fr] gap-6 flex-1">
          {/* PGN Input */}
          <section className="rounded-[8px] border border-[var(--border)] bg-[var(--surface)] p-6 space-y-4 flex flex-col">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold">Paste PGN</h2>
              <div className="flex items-center gap-1 rounded-[6px] border border-[var(--border)] bg-[var(--bg)] p-0.5">
                {DEPTHS.map((d) => (
                  <button
                    key={d.value}
                    type="button"
                    onClick={() => onDepthChange(d.value)}
                    className={`px-2.5 py-1 text-xs font-medium rounded-[4px] transition-colors ${
                      depth === d.value
                        ? 'bg-[var(--accent)] text-[var(--accent-fg)]'
                        : 'text-[var(--muted)] hover:text-[var(--text)]'
                    }`}
                  >
                    {d.label}
                  </button>
                ))}
              </div>
            </div>

            <form onSubmit={handleReviewPgn} className="space-y-4 flex-1 flex flex-col">
              <textarea
                value={pgn}
                onChange={(e) => onPgnChange(e.target.value)}
                rows={14}
                placeholder={'[Event "Paris"]\n[White "Morphy"]\n...\n1. e4 e5 2. Nf3 d6 ...'}
                className="w-full flex-1 min-h-[260px] rounded-[6px] border border-[var(--border)] bg-[var(--bg)] p-3 text-xs font-mono text-[var(--text)] placeholder:text-[var(--muted)] focus:outline-none focus:border-[var(--accent)] resize-y"
              />
              <button
                type="submit"
                className="w-full py-2.5 px-4 rounded-[6px] bg-[var(--accent)] text-[var(--accent-fg)] text-sm font-medium hover:opacity-90 transition-opacity"
              >
                Review Game
              </button>
            </form>
          </section>

          {/* Chess.com Game History */}
          <section className="rounded-[8px] border border-[var(--border)] bg-[var(--surface)] p-6 space-y-4 flex flex-col">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <h2 className="text-base font-semibold">Game History</h2>
                {games.length > 0 && (
                  <span className="px-1.5 py-0.5 text-[11px] rounded bg-[var(--surface-2)] text-[var(--muted)] tabular-nums">
                    {games.length}
                  </span>
                )}
              </div>
              <span className="text-xs text-[var(--muted)]">Accuracy</span>
            </div>

            <form onSubmit={handleFetchGames} className="flex gap-2">
              <input
                type="text"
                value={username}
                onChange={(e) => {
                  const v = e.target.value
                  setUsername(v)
                  setUsernamePref(v)
                }}
                placeholder="Chess.com username"
                className="flex-1 rounded-[6px] border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-sm text-[var(--text)] placeholder:text-[var(--muted)] focus:outline-none focus:border-[var(--accent)]"
              />
              <button
                type="submit"
                disabled={loadingGames || !username.trim()}
                className="px-4 py-2 rounded-[6px] border border-[var(--border)] bg-[var(--surface-2)] text-sm font-medium text-[var(--text)] hover:border-[var(--muted)]"
              >
                {loadingGames ? 'Loading...' : 'Refresh'}
              </button>
            </form>

            {gamesErr && <p className="text-sm text-[#ee6b55]">{gamesErr}</p>}

            <div className="flex-1 overflow-y-auto min-h-[300px] max-h-[calc(100vh-270px)] divide-y divide-[var(--border)] border border-[var(--border)] rounded-[6px] bg-[var(--bg)]">
              {games.length === 0 ? (
                <div className="p-6 text-center text-sm text-[var(--muted)]">
                  {loadingGames ? 'Loading recent games...' : 'Enter a username to load recent games.'}
                </div>
              ) : (
                games.map((g, i) => {
                  const isWhite =
                    g.white.username.toLowerCase() === activeUser.toLowerCase()
                  const me = isWhite ? g.white : g.black
                  const opp = isWhite ? g.black : g.white
                  const outcome = outcomeFor(me.result)
                  const cached = getAnyCachedReview(g.pgn)
                  const acc =
                    cached && !cached.partial
                      ? isWhite
                        ? cached.white.accuracy
                        : cached.black.accuracy
                      : null
                  const partialLabel =
                    cached?.partial && cached.moves.length > 0
                      ? `${cached.moves.length}/${cached.totalMoves ?? '?'}`
                      : null

                  return (
                    <button
                      key={g.url || i}
                      type="button"
                      onClick={() => onStartReview(g.pgn, depth)}
                      className="w-full text-left px-3.5 py-2.5 hover:bg-[var(--surface-2)] transition-colors flex items-center justify-between gap-3"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="flex items-center gap-1.5 w-16 shrink-0" title={g.time_class}>
                          <TimeIcon timeClass={g.time_class} />
                          <span className="text-xs text-[var(--muted)] capitalize truncate">
                            {g.time_class}
                          </span>
                        </div>
                        <span className="text-sm font-medium truncate">
                          {opp.username}{' '}
                          <span className="text-xs font-normal text-[var(--muted)] tabular-nums">
                            ({opp.rating})
                          </span>
                        </span>
                      </div>

                      <div className="flex items-center gap-3 shrink-0">
                        <span
                          title={outcome}
                          className={`w-[18px] h-[18px] rounded-[4px] inline-flex items-center justify-center ${
                            outcome === 'win'
                              ? 'bg-[#81b64c] text-[#1a1815]'
                              : outcome === 'draw'
                                ? 'bg-[#7a766e] text-[#1a1815]'
                                : 'bg-[#e03e36] text-[#1a1815]'
                          }`}
                        >
                          {outcome === 'win' ? (
                            <svg width="11" height="11" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="3.2" strokeLinecap="round" aria-hidden="true">
                              <path d="M8 3v10M3 8h10" />
                            </svg>
                          ) : outcome === 'draw' ? (
                            <svg width="11" height="11" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="3.2" strokeLinecap="round" aria-hidden="true">
                              <path d="M3 6h10M3 10h10" />
                            </svg>
                          ) : (
                            <svg width="11" height="11" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="3.2" strokeLinecap="round" aria-hidden="true">
                              <path d="M3 8h10" />
                            </svg>
                          )}
                        </span>

                        {acc != null ? (
                          <span className="w-12 text-right text-xs font-semibold tabular-nums text-[var(--text)]">
                            {acc.toFixed(1)}
                          </span>
                        ) : partialLabel ? (
                          <span
                            title="Partially reviewed — click to view"
                            className="w-12 text-right text-[11px] font-medium tabular-nums text-[var(--muted)]"
                          >
                            {partialLabel}
                          </span>
                        ) : (
                          <span className="w-12 flex justify-end">
                            <span
                              title="Review game"
                              className="w-7 h-7 rounded-[6px] bg-[var(--accent)] text-[var(--accent-fg)] inline-flex items-center justify-center"
                            >
                              <svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                                <path d="M12 2l2.9 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l7.1-1.01L12 2z" />
                              </svg>
                            </span>
                          </span>
                        )}
                      </div>
                    </button>
                  )
                })
              )}
            </div>
          </section>
        </div>
      </main>
    </div>
  )
}
