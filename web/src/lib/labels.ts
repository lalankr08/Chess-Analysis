import type { MoveClass } from '../types'

export interface LabelMeta {
  key: MoveClass
  label: string
  color: string
  badge: string
  isMistake: boolean
}

export const LABELS: Record<MoveClass, LabelMeta> = {
  brilliant: { key: 'brilliant', label: 'Brilliant', color: '#1baca6', badge: '!!', isMistake: false },
  great: { key: 'great', label: 'Great', color: '#5c8bb0', badge: '!', isMistake: false },
  best: { key: 'best', label: 'Best', color: '#98bc4b', badge: 'star', isMistake: false },
  excellent: { key: 'excellent', label: 'Excellent', color: '#98bc4b', badge: 'thumb', isMistake: false },
  good: { key: 'good', label: 'Good', color: '#97af8b', badge: 'check', isMistake: false },
  book: { key: 'book', label: 'Book', color: '#a88865', badge: 'book', isMistake: false },
  forced: { key: 'forced', label: 'Forced', color: '#7a828e', badge: 'forced', isMistake: false },
  inaccuracy: { key: 'inaccuracy', label: 'Inaccuracy', color: '#f7c045', badge: '?!', isMistake: true },
  mistake: { key: 'mistake', label: 'Mistake', color: '#e58f2a', badge: '?', isMistake: true },
  miss: { key: 'miss', label: 'Miss', color: '#ee6b55', badge: 'x', isMistake: true },
  blunder: { key: 'blunder', label: 'Blunder', color: '#ca3431', badge: '??', isMistake: true },
}

export const LABEL_ORDER: MoveClass[] = [
  'brilliant',
  'great',
  'best',
  'excellent',
  'good',
  'book',
  'forced',
  'inaccuracy',
  'mistake',
  'miss',
  'blunder',
]
