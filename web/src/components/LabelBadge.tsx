import type { MoveClass } from '../types'
import { LABELS } from '../lib/labels'

interface Props {
  cls: MoveClass
  size?: 'sm' | 'md' | 'lg'
}

export function LabelBadge({ cls, size = 'sm' }: Props) {
  const meta = LABELS[cls]
  const dim =
    size === 'lg' ? 'w-6 h-6 text-[11px]' : size === 'md' ? 'w-5 h-5 text-[10px]' : 'w-4 h-4 text-[9px]'
  const iconDim = size === 'lg' ? 13 : size === 'md' ? 11 : 9

  const renderInner = () => {
    switch (meta.badge) {
      case 'star':
        return (
          <svg width={iconDim} height={iconDim} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
            <path d="M12 2l2.9 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l7.1-1.01L12 2z" />
          </svg>
        )
      case 'thumb':
        return (
          <svg width={iconDim} height={iconDim} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
            <path d="M2 20h3V9H2v11zm20-10c0-1.1-.9-2-2-2h-6.31l.95-4.57.03-.32c0-.41-.17-.79-.44-1.06L13.17 1 7.59 6.59C7.22 6.95 7 7.45 7 8v10c0 1.1.9 2 2 2h9c.83 0 1.54-.5 1.84-1.22l3.02-7.05c.09-.23.14-.47.14-.73v-1z" />
          </svg>
        )
      case 'check':
        return (
          <svg width={iconDim} height={iconDim} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <polyline points="20 6 9 17 4 12" />
          </svg>
        )
      case 'book':
        return (
          <svg width={iconDim} height={iconDim} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
            <path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20V3H6.5A2.5 2.5 0 0 0 4 5.5v14zM6.5 19A.5.5 0 0 0 6 19.5a.5.5 0 0 0 .5.5H20v-1H6.5z" />
          </svg>
        )
      case 'forced':
        return (
          <svg width={iconDim} height={iconDim} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M5 12h14M13 5l7 7-7 7" />
          </svg>
        )
      default:
        return <span className="font-bold leading-none tracking-tighter">{meta.badge}</span>
    }
  }

  return (
    <span
      title={meta.label}
      style={{ backgroundColor: meta.color }}
      className={`${dim} inline-flex items-center justify-center rounded-full text-white shrink-0 select-none shadow-xs`}
    >
      {renderInner()}
    </span>
  )
}
