import { useRef } from 'react'
import {
  Area,
  AreaChart,
  ReferenceDot,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  YAxis,
} from 'recharts'

interface Props {
  graph: number[]
  ply: number
  onSelectPly: (ply: number) => void
}

export function EvalGraph({ graph, ply, onSelectPly }: Props) {
  const hoveredPlyRef = useRef<number | null>(null)
  const data = graph.map((winPct, idx) => ({
    ply: idx,
    winPct,
  }))

  const clampedPly = Math.max(0, Math.min(graph.length - 1, ply))
  const currentVal = graph[clampedPly] ?? 50

  return (
    <div
      className="w-full h-24 rounded-md border border-[var(--border)] bg-[var(--surface)] px-2 pt-2 pb-1 cursor-pointer"
      onClick={() => {
        if (hoveredPlyRef.current !== null) {
          onSelectPly(hoveredPlyRef.current)
        }
      }}
      onMouseLeave={() => {
        hoveredPlyRef.current = null
      }}
    >
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart
          data={data}
          margin={{ top: 4, right: 4, left: 4, bottom: 0 }}
          onClick={(state) => {
            const raw = state?.activeTooltipIndex
            const idx = typeof raw === 'number' ? raw : typeof raw === 'string' ? Number(raw) : NaN
            if (!Number.isNaN(idx) && idx >= 0 && idx < graph.length) {
              onSelectPly(idx)
            }
          }}
        >
          <YAxis domain={[0, 100]} hide />
          <ReferenceLine y={50} stroke="var(--border)" strokeDasharray="3 3" />
          <ReferenceLine x={clampedPly} stroke="var(--accent)" strokeWidth={1.5} />
          <Tooltip
            cursor={{ stroke: 'var(--muted)', strokeWidth: 1 }}
            content={({ active, payload }) => {
              if (!active || !payload?.length) return null
              const pt = payload[0].payload as { ply: number; winPct: number }
              hoveredPlyRef.current = pt.ply
              const moveLabel =
                pt.ply === 0
                  ? 'Start'
                  : `${Math.ceil(pt.ply / 2)}${pt.ply % 2 === 1 ? '.' : '...'} (ply ${pt.ply})`
              return (
                <div className="rounded border border-[var(--border)] bg-[var(--surface-2)] px-2 py-1 text-xs text-[var(--text)]">
                  <div>{moveLabel}</div>
                  <div className="text-[var(--muted)]">White win: {pt.winPct.toFixed(1)}%</div>
                </div>
              )
            }}
          />
          <Area
            type="monotone"
            dataKey="winPct"
            stroke="#c8ccd4"
            strokeWidth={1.5}
            fill="#9ca3af"
            fillOpacity={0.22}
            isAnimationActive={false}
          />
          <ReferenceDot
            x={clampedPly}
            y={currentVal}
            r={3.5}
            fill="var(--accent)"
            stroke="var(--surface)"
            strokeWidth={1.5}
          />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  )
}
