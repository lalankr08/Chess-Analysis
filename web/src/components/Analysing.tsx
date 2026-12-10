import { useEffect, useState } from 'react'
import { WS_BASE } from '../config'
import type { DepthOption, ReviewResult } from '../types'

interface Props {
  pgn: string
  depth: DepthOption
  onDone: (result: ReviewResult) => void
  onError: (msg: string) => void
  onCancel: () => void
}

type WsMsg =
  | { type: 'progress'; done: number; total: number }
  | { type: 'result'; data: ReviewResult }
  | { type: 'error'; msg: string }

export function Analysing({ pgn, depth, onDone, onError, onCancel }: Props) {
  const [progress, setProgress] = useState({ done: 0, total: 0 })

  useEffect(() => {
    let cancelled = false
    let finished = false
    const ws = new WebSocket(`${WS_BASE}/ws/review`)

    ws.onopen = () => {
      if (cancelled) {
        ws.close()
        return
      }
      ws.send(JSON.stringify({ pgn, depth }))
    }

    ws.onmessage = (ev) => {
      if (cancelled) return
      try {
        const msg = JSON.parse(ev.data) as WsMsg
        if (msg.type === 'progress') {
          setProgress({ done: msg.done, total: msg.total })
        } else if (msg.type === 'result') {
          finished = true
          ws.close()
          onDone(msg.data)
        } else if (msg.type === 'error') {
          finished = true
          ws.close()
          onError(msg.msg || 'Analysis failed.')
        }
      } catch {
        finished = true
        ws.close()
        onError('Received invalid response from server.')
      }
    }

    ws.onerror = () => {
      if (cancelled || finished) return
      finished = true
      onError('WebSocket connection error. Is the backend running on port 8000?')
    }

    ws.onclose = () => {
      if (cancelled || finished) return
      finished = true
      onError('WebSocket connection dropped before analysis finished.')
    }

    return () => {
      cancelled = true
      if (ws.readyState === WebSocket.OPEN) {
        ws.close()
      }
    }
  }, [pgn, depth, onDone, onError])

  const pct = progress.total > 0 ? Math.round((progress.done / progress.total) * 100) : 0

  return (
    <div className="min-h-screen flex items-center justify-center px-6">
      <div className="w-full max-w-md rounded-lg border border-[var(--border)] bg-[var(--surface)] p-6 space-y-4">
        <div className="flex items-center justify-between text-sm">
          <span className="font-medium">
            {progress.total > 0 ? `Analysing ${progress.done}/${progress.total}` : 'Starting analysis...'}
          </span>
          <span className="text-[var(--muted)] tabular-nums">{pct}%</span>
        </div>

        <div className="w-full h-1.5 rounded-full bg-[var(--surface-2)] overflow-hidden">
          <div
            className="h-full bg-[var(--accent)] transition-[width] duration-200 ease-out"
            style={{ width: `${pct}%` }}
          />
        </div>

        <div className="flex items-center justify-between pt-1">
          <span className="text-xs text-[var(--muted)]">Depth {depth}</span>
          <button
            type="button"
            onClick={onCancel}
            className="text-xs text-[var(--muted)] hover:text-[var(--text)]"
          >
            Cancel
          </button>
        </div>
      </div>
    </div>
  )
}
