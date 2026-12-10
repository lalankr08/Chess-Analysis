import type { ReviewResult } from '../types'

const PREFIX = 'chess_review_v1:'

function hashKey(pgn: string, depth: number): string {
  const s = `${depth}:${pgn.trim()}`
  let h = 2166136261
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return PREFIX + (h >>> 0).toString(36) + '_' + s.length
}

export function getCachedReview(pgn: string, depth: number): ReviewResult | null {
  try {
    const raw = localStorage.getItem(hashKey(pgn, depth))
    return raw ? (JSON.parse(raw) as ReviewResult) : null
  } catch {
    return null
  }
}

export function setCachedReview(pgn: string, depth: number, data: ReviewResult): void {
  try {
    localStorage.setItem(hashKey(pgn, depth), JSON.stringify(data))
  } catch {
    // Ignore quota errors
  }
}
