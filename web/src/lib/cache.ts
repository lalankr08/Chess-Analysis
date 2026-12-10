import type { ReviewResult } from '../types'
import type { TreeState } from './tree'

const PREFIX = 'chess_review_v1:'
const LAST_GAME_KEY = 'chess_review_last_game_v1'
const LIVE_ENGINE_KEY = 'chess_review_live_engine_v1'
const SOUND_MUTE_KEY = 'chess_review_mute_v1'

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

export interface SavedSession {
  result: ReviewResult
  tree: TreeState
}

export function getLastSession(): SavedSession | null {
  try {
    const raw = localStorage.getItem(LAST_GAME_KEY)
    return raw ? (JSON.parse(raw) as SavedSession) : null
  } catch {
    return null
  }
}

export function setLastSession(session: SavedSession | null): void {
  try {
    if (!session) {
      localStorage.removeItem(LAST_GAME_KEY)
    } else {
      localStorage.setItem(LAST_GAME_KEY, JSON.stringify(session))
    }
  } catch {
    // Ignore quota errors
  }
}

export function getLiveEnginePref(): boolean {
  try {
    return localStorage.getItem(LIVE_ENGINE_KEY) === '1'
  } catch {
    return false
  }
}

export function setLiveEnginePref(on: boolean): void {
  try {
    localStorage.setItem(LIVE_ENGINE_KEY, on ? '1' : '0')
  } catch {
    // Ignore
  }
}

export function getMutePref(): boolean {
  try {
    return localStorage.getItem(SOUND_MUTE_KEY) === '1'
  } catch {
    return false
  }
}

export function setMutePref(muted: boolean): void {
  try {
    localStorage.setItem(SOUND_MUTE_KEY, muted ? '1' : '0')
  } catch {
    // Ignore
  }
}
