import { useEffect, useState } from 'react'
import { Chess } from 'chess.js'
import { API_BASE } from '../config'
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

  const [username, setUsername] = useState('')
  const [games, setGames] = useState<ChesscomGame[]>([])
  const [loadingGames, setLoadingGames] = useState(false)
  const [gamesErr, setGamesErr] = useState<string | null>(null)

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
        }
      })
      .catch(() => {
        if (!active) return
        setHealthErr(
          `Cannot reach backend at ${API_BASE}. Start it with: uv run uvicorn server:app --reload`
        )
      })
    return () => {
      active = false
    }
  }, [])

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

  async function handleFetchGames(e: React.FormEvent) {
    e.preventDefault()
    const user = username.trim()
    if (!user) return
    setLoadingGames(true)
    setGamesErr(null)
    setGames([])
    try {
      const r = await fetch(`${API_BASE}/chesscom/${encodeURIComponent(user)}/games?limit=10`)
      if (r.status === 404) {
        setGamesErr(`Chess.com user "${user}" not found.`)
        return
      }
      if (!r.ok) {
        setGamesErr(`Failed to fetch games (HTTP ${r.status}).`)
        return
      }
      const data = (await r.json()) as ChesscomGame[]
      if (data.length === 0) {
        setGamesErr(`No recent games with PGN found for "${user}".`)
      }
      setGames(data)
    } catch {
      setGamesErr('Could not reach backend to fetch Chess.com games.')
    } finally {
      setLoadingGames(false)
    }
  }

  const shownErr = localErr || error

  return (
    <div className="min-h-screen flex flex-col">
      <header className="border-b border-[var(--border)] bg-[var(--surface)]">
        <div className="max-w-5xl mx-auto px-6 h-14 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <span className="font-semibold tracking-tight text-[var(--text)]">Chess Review</span>
            {health?.found && (
              <span className="text-xs text-[var(--muted)]">Stockfish ready</span>
            )}
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onLoadSample}
              className="px-3 py-1.5 text-xs font-medium rounded border border-[var(--border)] bg-[var(--surface-2)] text-[var(--text)] hover:border-[var(--muted)]"
            >
              Load Opera Sample
            </button>
            <button
              type="button"
              onClick={onToggleTheme}
              className="px-3 py-1.5 text-xs font-medium rounded border border-[var(--border)] bg-[var(--surface-2)] text-[var(--text)] hover:border-[var(--muted)]"
            >
              {theme === 'dark' ? 'Light' : 'Dark'}
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-5xl w-full mx-auto px-6 py-8 space-y-6">
        {healthErr && (
          <div className="rounded-md border border-[#ca3431]/50 bg-[#ca3431]/10 px-4 py-3 text-sm text-[var(--text)]">
            <span className="font-medium text-[#ee6b55]">Engine unavailable: </span>
            {healthErr}
          </div>
        )}

        {shownErr && (
          <div className="rounded-md border border-[#ca3431]/50 bg-[#ca3431]/10 px-4 py-3 text-sm text-[var(--text)] flex items-center justify-between gap-4">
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

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
          {/* PGN Input */}
          <section className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold">Paste PGN</h2>
              <div className="flex items-center gap-1 rounded-md border border-[var(--border)] bg-[var(--bg)] p-0.5">
                {DEPTHS.map((d) => (
                  <button
                    key={d.value}
                    type="button"
                    onClick={() => onDepthChange(d.value)}
                    className={`px-2.5 py-1 text-xs font-medium rounded transition-colors ${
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

            <form onSubmit={handleReviewPgn} className="space-y-4">
              <textarea
                value={pgn}
                onChange={(e) => onPgnChange(e.target.value)}
                rows={11}
                placeholder={'[Event "Paris"]\n[White "Morphy"]\n...\n1. e4 e5 2. Nf3 d6 ...'}
                className="w-full rounded-md border border-[var(--border)] bg-[var(--bg)] p-3 text-xs font-mono text-[var(--text)] placeholder:text-[var(--muted)] focus:outline-none focus:border-[var(--accent)] resize-y"
              />
              <button
                type="submit"
                className="w-full py-2.5 px-4 rounded-md bg-[var(--accent)] text-[var(--accent-fg)] text-sm font-medium hover:opacity-90 transition-opacity"
              >
                Review Game
              </button>
            </form>
          </section>

          {/* Chess.com Recent Games */}
          <section className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-6 space-y-4 flex flex-col">
            <h2 className="text-base font-semibold">Chess.com Games</h2>

            <form onSubmit={handleFetchGames} className="flex gap-2">
              <input
                type="text"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="Chess.com username"
                className="flex-1 rounded-md border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-sm text-[var(--text)] placeholder:text-[var(--muted)] focus:outline-none focus:border-[var(--accent)]"
              />
              <button
                type="submit"
                disabled={loadingGames || !username.trim()}
                className="px-4 py-2 rounded-md border border-[var(--border)] bg-[var(--surface-2)] text-sm font-medium text-[var(--text)] hover:border-[var(--muted)]"
              >
                {loadingGames ? 'Loading...' : 'Fetch'}
              </button>
            </form>

            {gamesErr && (
              <p className="text-sm text-[#ee6b55]">{gamesErr}</p>
            )}

            <div className="flex-1 overflow-y-auto max-h-[310px] divide-y divide-[var(--border)] border border-[var(--border)] rounded-md bg-[var(--bg)]">
              {games.length === 0 ? (
                <div className="p-6 text-center text-sm text-[var(--muted)]">
                  Enter a username to load recent games.
                </div>
              ) : (
                games.map((g, i) => (
                  <button
                    key={g.url || i}
                    type="button"
                    onClick={() => onStartReview(g.pgn, depth)}
                    className="w-full text-left px-3.5 py-2.5 hover:bg-[var(--surface-2)] transition-colors flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0 space-y-0.5">
                      <div className="text-sm font-medium truncate">
                        {g.white.username} ({g.white.rating}) vs {g.black.username} ({g.black.rating})
                      </div>
                      <div className="text-xs text-[var(--muted)] flex items-center gap-2">
                        <span className="capitalize">{g.time_class}</span>
                        <span>{g.white.result} / {g.black.result}</span>
                      </div>
                    </div>
                    <span className="text-xs font-medium text-[var(--accent)] shrink-0">
                      Review
                    </span>
                  </button>
                ))
              )}
            </div>
          </section>
        </div>
      </main>
    </div>
  )
}
