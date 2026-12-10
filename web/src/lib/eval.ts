import type { EvalScore } from '../types'

export function formatEval(ev: EvalScore): string {
  if (ev.mate !== undefined) {
    if (ev.mate === 0) return ev.win === 'black' ? '0-1' : '1-0'
    return `M${Math.abs(ev.mate)}`
  }
  const pawns = ev.cp / 100
  if (Math.abs(pawns) < 0.05) return '0.0'
  return pawns > 0 ? `+${pawns.toFixed(1)}` : pawns.toFixed(1)
}

/** Returns White's bar percentage [5..95] (or 0/100 for mate). */
export function evalToBarPct(ev: EvalScore): number {
  if (ev.mate !== undefined) {
    if (ev.mate === 0) return ev.win === 'black' ? 0 : 100
    return ev.mate > 0 ? 100 : 0
  }
  // Smooth sigmoid-like clamp around +/- 10 pawns
  const cp = Math.max(-1000, Math.min(1000, ev.cp))
  const pct = 50 + 50 * (2 / (1 + Math.exp(-0.004 * cp)) - 1)
  return Math.max(4, Math.min(96, pct))
}

export function isWhiteWinning(ev: EvalScore): boolean {
  if (ev.mate !== undefined) {
    if (ev.mate === 0) return ev.win !== 'black'
    return ev.mate > 0
  }
  return ev.cp >= 0
}
