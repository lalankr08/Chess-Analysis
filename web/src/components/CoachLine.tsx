import type { MoveClass } from '../types'
import type { MoveNode } from '../lib/tree'
import { LABELS } from '../lib/labels'
import { LabelBadge } from './LabelBadge'

export interface RetryState {
  targetNodeId: string
  bestUci: string | null
  status: 'prompt' | 'wrong' | 'correct'
  lastCls?: MoveClass
  showHint?: boolean
}

interface Props {
  node: MoveNode
  retry: RetryState | null
  onStartRetry: () => void
  onShowHint: () => void
  onCancelRetry: () => void
  onPlayPv: (pvSan: string[], upToIndex: number) => void
}

export function CoachLine({
  node,
  retry,
  onStartRetry,
  onShowHint,
  onCancelRetry,
  onPlayPv,
}: Props) {
  const mv = node.data

  if (retry) {
    const isCorrect = retry.status === 'correct'
    const isWrong = retry.status === 'wrong'
    return (
      <div className="rounded-[8px] border border-[var(--border)] bg-[var(--surface)] px-4 py-3 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            {isCorrect && <LabelBadge cls="best" size="md" />}
            {isWrong && retry.lastCls && <LabelBadge cls={retry.lastCls} size="md" />}
            <span className="text-sm font-medium">
              {isCorrect ? (
                <span style={{ color: LABELS.best.color }}>Correct!</span>
              ) : isWrong && retry.lastCls ? (
                <>
                  <span style={{ color: LABELS[retry.lastCls].color }}>
                    {LABELS[retry.lastCls].label}
                  </span>
                  {' — try again.'}
                </>
              ) : (
                'Find a better move on the board.'
              )}
            </span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {!isCorrect && retry.bestUci && (
              <button
                type="button"
                onClick={onShowHint}
                className="px-2.5 py-1 text-xs rounded-[6px] border border-[var(--border)] bg-[var(--surface-2)] hover:border-[var(--muted)]"
              >
                Show
              </button>
            )}
            <button
              type="button"
              onClick={onCancelRetry}
              className="px-2.5 py-1 text-xs rounded-[6px] border border-[var(--border)] bg-[var(--surface-2)] hover:border-[var(--muted)]"
            >
              Done
            </button>
          </div>
        </div>
      </div>
    )
  }

  if (!mv) {
    return (
      <div className="rounded-[8px] border border-[var(--border)] bg-[var(--surface)] px-4 py-3 text-sm text-[var(--muted)]">
        {node.pending
          ? node.isMain
            ? 'Reviewing this move...'
            : 'Analysing move...'
          : 'Starting position — play any move on the board to explore.'}
      </div>
    )
  }

  const meta = LABELS[mv.cls]
  const canRetry = node.isMain && meta.isMistake
  const showBest = mv.best_san && mv.best_san !== mv.san && mv.cls !== 'book'

  return (
    <div className="rounded-[8px] border border-[var(--border)] bg-[var(--surface)] px-4 py-3 space-y-2">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <LabelBadge cls={mv.cls} size="md" />
          <span className="text-sm font-medium truncate">
            {mv.san} is{' '}
            <span style={{ color: meta.color }} className="font-semibold">
              {meta.label.toLowerCase()}
            </span>
            {showBest ? `. Best was ${mv.best_san}.` : '.'}
          </span>
        </div>
        {canRetry && (
          <button
            type="button"
            onClick={onStartRetry}
            className="px-2.5 py-1 text-xs font-medium rounded-[6px] bg-[var(--accent)] text-[var(--accent-fg)] shrink-0 hover:opacity-90"
          >
            Retry
          </button>
        )}
      </div>

      {mv.pv.length > 0 && (
        <div className="flex flex-wrap items-center gap-1 text-xs font-mono text-[var(--muted)]">
          <span className="mr-1 font-sans">Best:</span>
          {mv.pv.map((san, idx) => (
            <button
              key={`${san}-${idx}`}
              type="button"
              onClick={() => onPlayPv(mv.pv, idx)}
              className="px-1 py-0.5 rounded hover:bg-[var(--surface-2)] hover:text-[var(--text)]"
            >
              {san}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
