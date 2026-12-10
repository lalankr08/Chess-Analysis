import { useEffect, useRef, useState } from 'react'
import { WS_BASE } from '../config'
import { formatEval, isWhiteWinning } from '../lib/eval'
import type { LiveInfo, LiveLine } from '../types'

interface Props {
  fen: string
  enabled: boolean
  onToggle: () => void
  onLiveEval?: (info: LiveInfo | null) => void
  onPlayPv: (pvSan: string[], upToIndex: number) => void
  onError: (msg: string) => void
}

export function EngineLines({
  fen,
  enabled,
  onToggle,
  onLiveEval,
  onPlayPv,
  onError,
}: Props) {
  const [info, setInfo] = useState<LiveInfo | null>(null)
  const wsRef = useRef<WebSocket | null>(null)
  const fenRef = useRef(fen)
  fenRef.current = fen

  useEffect(() => {
    if (!enabled) {
      setInfo(null)
      onLiveEval?.(null)
      if (wsRef.current) {
        wsRef.current.close()
        wsRef.current = null
      }
      return
    }

    let cancelled = false
    const ws = new WebSocket(`${WS_BASE}/ws/live`)
    wsRef.current = ws

    ws.onopen = () => {
      if (cancelled) {
        ws.close()
        return
      }
      ws.send(JSON.stringify({ fen: fenRef.current, multipv: 3 }))
    }

    ws.onmessage = (ev) => {
      if (cancelled) return
      try {
        const msg = JSON.parse(ev.data) as LiveInfo | { type: 'error'; msg: string }
        if (msg.type === 'error') {
          onError(msg.msg || 'Live engine error')
          return
        }
        if (msg.type === 'info' && msg.fen === fenRef.current) {
          setInfo(msg)
          onLiveEval?.(msg)
        }
      } catch {
        // ignore malformed
      }
    }

    ws.onerror = () => {
      if (!cancelled) onError('Live engine WebSocket error')
    }

    return () => {
      cancelled = true
      if (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING) {
        ws.close()
      }
      wsRef.current = null
    }
  }, [enabled, onError, onLiveEval])

  useEffect(() => {
    if (!enabled) return
    setInfo(null)
    onLiveEval?.(null)
    const ws = wsRef.current
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ fen, multipv: 3 }))
    }
  }, [fen, enabled, onLiveEval])

  const lines: LiveLine[] = info?.lines ?? []

  return (
    <div className="rounded-[8px] border border-[var(--border)] bg-[var(--surface)] px-3.5 py-2.5 space-y-2">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <span className="text-xs font-medium text-[var(--muted)]">Engine lines</span>
          {enabled && info && (
            <span className="text-[11px] text-[var(--muted)] tabular-nums">
              depth {info.depth}
            </span>
          )}
        </div>
        <button
          type="button"
          onClick={onToggle}
          className={`px-2 py-0.5 text-[11px] font-medium rounded-[6px] border transition-colors ${
            enabled
              ? 'bg-[var(--accent)] text-[var(--accent-fg)] border-transparent'
              : 'bg-[var(--surface-2)] text-[var(--muted)] border-[var(--border)] hover:text-[var(--text)]'
          }`}
        >
          {enabled ? 'On' : 'Off'}
        </button>
      </div>

      {enabled && (
        <div className="space-y-1">
          {lines.length === 0 ? (
            <div className="text-xs text-[var(--muted)] py-1">Calculating...</div>
          ) : (
            lines.slice(0, 3).map((line, i) => {
              const evStr = formatEval(line.eval)
              const whiteAdv = isWhiteWinning(line.eval)
              return (
                <div
                  key={i}
                  className="flex items-center gap-2 text-xs font-mono overflow-hidden"
                >
                  <span
                    className={`px-1.5 py-0.5 rounded-[4px] text-[11px] font-semibold tabular-nums shrink-0 ${
                      whiteAdv
                        ? 'bg-[#e8e6e3] text-[#22201d]'
                        : 'bg-[#22201d] text-[#e8e6e3] border border-[var(--border)]'
                    }`}
                  >
                    {evStr}
                  </span>
                  <div className="flex items-center gap-1 overflow-x-auto whitespace-nowrap py-0.5">
                    {line.pv_san.slice(0, 8).map((san, idx) => (
                      <button
                        key={`${san}-${idx}`}
                        type="button"
                        onClick={() => onPlayPv(line.pv_san, idx)}
                        className="px-1 rounded hover:bg-[var(--surface-2)] text-[var(--text)]"
                      >
                        {san}
                      </button>
                    ))}
                  </div>
                </div>
              )
            })
          )}
        </div>
      )}
    </div>
  )
}
