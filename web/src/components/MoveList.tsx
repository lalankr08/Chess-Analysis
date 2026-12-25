import { Fragment, useEffect, useMemo, useRef } from 'react'
import { LABELS } from '../lib/labels'
import type { MoveNode } from '../lib/tree'
import { LabelBadge } from './LabelBadge'

interface Props {
  nodes: Record<string, MoveNode>
  rootId: string
  curId: string
  onlyMistakes: boolean
  onSelect: (id: string) => void
  onDelete: (id: string) => void
}

function movePrefix(ply: number): string {
  const num = Math.ceil(ply / 2)
  return ply % 2 === 1 ? `${num}. ` : `${num}... `
}

function collectBranchLine(
  nodes: Record<string, MoveNode>,
  startId: string,
  startPly: number
): { node: MoveNode; ply: number }[] {
  const out: { node: MoveNode; ply: number }[] = []
  let id: string | undefined = startId
  let ply = startPly
  while (id && nodes[id]) {
    out.push({ node: nodes[id], ply })
    id = nodes[id].children[0]
    ply++
  }
  return out
}

export function MoveList({
  nodes,
  rootId,
  curId,
  onlyMistakes,
  onSelect,
  onDelete,
}: Props) {
  const activeRef = useRef<HTMLButtonElement | null>(null)

  useEffect(() => {
    activeRef.current?.scrollIntoView({ block: 'nearest' })
  }, [curId])

  const mainNodes = useMemo(() => {
    const list: MoveNode[] = []
    let id = nodes[rootId]?.children.find((c) => nodes[c]?.isMain)
    while (id && nodes[id]) {
      list.push(nodes[id])
      id = nodes[id].children.find((c) => nodes[c]?.isMain)
    }
    return list
  }, [nodes, rootId])

  const rows = useMemo(() => {
    const r: { num: number; white?: MoveNode; black?: MoveNode }[] = []
    for (const n of mainNodes) {
      const ply = n.data?.ply ?? (parseInt(n.id.slice(1), 10) || 1)
      const num = Math.ceil(ply / 2)
      if (ply % 2 === 1) {
        r.push({ num, white: n })
      } else {
        const last = r[r.length - 1]
        if (last && last.num === num && !last.black) {
          last.black = n
        } else {
          r.push({ num, black: n })
        }
      }
    }
    return r
  }, [mainNodes])

  // Variations branching from root (before 1. e4) or from any main-line move
  const rootVars = useMemo(() => {
    const root = nodes[rootId]
    if (!root) return []
    return root.children
      .filter((cid) => nodes[cid] && !nodes[cid].isMain)
      .map((cid) => ({ rootChildId: cid, line: collectBranchLine(nodes, cid, 1) }))
  }, [nodes, rootId])

  return (
    <div className="rounded-[8px] border border-[var(--border)] bg-[var(--surface)] overflow-hidden flex flex-col flex-1 min-h-[180px]">
      <div className="px-3 py-2 border-b border-[var(--border)] text-xs font-medium text-[var(--muted)] flex justify-between shrink-0">
        <span>Moves</span>
        <span className="tabular-nums">{mainNodes.length} plies</span>
      </div>

      <div className="flex-1 min-h-0 max-h-72 min-[960px]:max-h-none overflow-y-auto divide-y divide-[var(--border)]/40 text-sm">
        {rootVars.map((v) => (
          <VariationRow
            key={v.rootChildId}
            rootChildId={v.rootChildId}
            line={v.line}
            curId={curId}
            activeRef={activeRef}
            onSelect={onSelect}
            onDelete={onDelete}
          />
        ))}

        {rows.map((row) => {
          const rowMoves = [row.white, row.black].filter((x): x is MoveNode => Boolean(x))
          const branchVars = rowMoves.flatMap((m) => {
            const mPly = m.data?.ply ?? (parseInt(m.id.slice(1), 10) || 0)
            const nextPly = mPly + 1
            return m.children
              .filter((cid) => nodes[cid] && !nodes[cid].isMain)
              .map((cid) => ({
                rootChildId: cid,
                line: collectBranchLine(nodes, cid, nextPly),
              }))
          })

          return (
            <Fragment key={row.num}>
              <div className="grid grid-cols-[40px_1fr_1fr] items-center">
                <span className="px-2.5 py-1.5 text-xs text-[var(--muted)] tabular-nums">
                  {row.num}.
                </span>
                {[row.white, row.black].map((m, idx) =>
                  m ? (
                    <button
                      key={m.id}
                      ref={m.id === curId ? activeRef : null}
                      type="button"
                      onClick={() => onSelect(m.id)}
                      className={`px-2.5 py-1.5 text-left flex items-center gap-1.5 transition-colors ${
                        m.id === curId
                          ? 'bg-[var(--accent)]/20 text-[var(--text)] font-semibold'
                          : 'hover:bg-[var(--surface-2)]'
                      } ${
                        onlyMistakes && m.data && !LABELS[m.data.cls].isMistake ? 'opacity-45' : ''
                      }`}
                    >
                      {m.data && <LabelBadge cls={m.data.cls} size="sm" />}
                      <span className="font-mono text-xs">{m.san}</span>
                    </button>
                  ) : (
                    <span key={idx} className="px-2.5 py-1.5" />
                  )
                )}
              </div>

              {branchVars.map((v) => (
                <VariationRow
                  key={v.rootChildId}
                  rootChildId={v.rootChildId}
                  line={v.line}
                  curId={curId}
                  activeRef={activeRef}
                  onSelect={onSelect}
                  onDelete={onDelete}
                />
              ))}
            </Fragment>
          )
        })}
      </div>
    </div>
  )
}

function VariationRow({
  rootChildId,
  line,
  curId,
  activeRef,
  onSelect,
  onDelete,
}: {
  rootChildId: string
  line: { node: MoveNode; ply: number }[]
  curId: string
  activeRef: React.MutableRefObject<HTMLButtonElement | null>
  onSelect: (id: string) => void
  onDelete: (id: string) => void
}) {
  return (
    <div
      onContextMenu={(e) => {
        e.preventDefault()
        onDelete(rootChildId)
      }}
      title="Right-click or press x to delete variation"
      className="px-3 py-1 pl-6 bg-[var(--bg)]/45 text-xs text-[var(--muted)] flex items-start justify-between gap-2"
    >
      <div className="flex flex-wrap items-center gap-x-1 gap-y-0.5 font-mono">
        <span>(</span>
        {line.map(({ node, ply }, i) => {
          const showNum = i === 0 || ply % 2 === 1
          return (
            <button
              key={node.id}
              ref={node.id === curId ? activeRef : null}
              type="button"
              onClick={() => onSelect(node.id)}
              className={`px-1 rounded inline-flex items-center gap-1 ${
                node.id === curId
                  ? 'bg-[var(--accent)]/25 text-[var(--text)] font-semibold'
                  : 'hover:bg-[var(--surface-2)] hover:text-[var(--text)]'
              }`}
            >
              {showNum && <span className="text-[11px]">{movePrefix(ply)}</span>}
              <span>{node.san}</span>
              {node.data && <LabelBadge cls={node.data.cls} size="sm" />}
            </button>
          )
        })}
        <span>)</span>
      </div>
      <button
        type="button"
        onClick={() => onDelete(rootChildId)}
        title="Delete variation"
        className="text-[11px] text-[var(--muted)] hover:text-[#ee6b55] px-1 shrink-0"
      >
        x
      </button>
    </div>
  )
}
