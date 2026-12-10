import type { EvalScore } from '../types'
import { evalToBarPct, formatEval, isWhiteWinning } from '../lib/eval'

interface Props {
  evalScore: EvalScore
  orientation: 'white' | 'black'
}

export function EvalBar({ evalScore, orientation }: Props) {
  const whitePct = evalToBarPct(evalScore)
  const label = formatEval(evalScore)
  const whiteAdv = isWhiteWinning(evalScore)

  // When white is at bottom (normal): white fills from bottom, black from top.
  // When flipped (black at bottom): black fills from bottom, white from top.
  const whiteStyle =
    orientation === 'white'
      ? { height: `${whitePct}%`, bottom: 0 }
      : { height: `${whitePct}%`, top: 0 }

  const showAtBottom = orientation === 'white' ? whiteAdv : !whiteAdv

  return (
    <div
      className="relative w-7 shrink-0 rounded overflow-hidden border border-[var(--border)] bg-[#26282d] select-none"
      title={`Evaluation: ${label}`}
    >
      <div
        className="absolute left-0 right-0 bg-[#f0f1f4] transition-[height] duration-300 ease-out"
        style={whiteStyle}
      />
      <span
        className={`absolute left-0 right-0 text-center text-[10px] font-semibold leading-none px-0.5 ${
          showAtBottom ? 'bottom-1.5' : 'top-1.5'
        } ${whiteAdv ? 'text-[#18191c]' : 'text-[#f0f1f4]'}`}
      >
        {label}
      </span>
    </div>
  )
}
