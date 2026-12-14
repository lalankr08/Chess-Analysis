import type { MoveReview, ReviewResult } from '../types'

export interface MoveNode {
  id: string
  fen: string
  san: string | null
  uci: string | null
  parentId: string | null
  children: string[]
  data: MoveReview | null
  isMain: boolean
  pending?: boolean
}

export interface TreeState {
  nodes: Record<string, MoveNode>
  rootId: string
  curId: string
  lastMainId: string
}

export const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1'

export type TreeAction =
  | { type: 'INIT'; result: ReviewResult; saved?: TreeState | null }
  | { type: 'SELECT'; id: string }
  | { type: 'PLAY_MOVE'; id?: string; fen: string; san: string; uci: string; data?: MoveReview | null }
  | { type: 'SET_DATA'; id: string; data: MoveReview }
  | { type: 'SET_MAIN_MOVE'; ply: number; data: MoveReview }
  | { type: 'SYNC_MAIN_MOVES'; moves: MoveReview[] }
  | { type: 'CLEAR_PENDING'; id: string }
  | { type: 'DELETE_NODE'; id: string }
  | { type: 'PREV' }
  | { type: 'NEXT' }
  | { type: 'START' }
  | { type: 'END' }
  | { type: 'BACK_TO_GAME' }
  | { type: 'JUMP_PLY'; ply: number }

let seq = 1
function nextId(prefix = 'v'): string {
  return `${prefix}${Date.now().toString(36)}_${seq++}`
}

export function buildInitialTree(result: ReviewResult): TreeState {
  const rootId = 'm0'
  const nodes: Record<string, MoveNode> = {
    [rootId]: {
      id: rootId,
      fen: result.moves[0]?.fen_before ?? START_FEN,
      san: null,
      uci: null,
      parentId: null,
      children: [],
      data: null,
      isMain: true,
    },
  }

  let prevId = rootId
  for (const mv of result.moves) {
    const id = `m${mv.ply}`
    nodes[id] = {
      id,
      fen: mv.fen,
      san: mv.san,
      uci: mv.uci,
      parentId: prevId,
      children: [],
      data: mv,
      isMain: true,
    }
    nodes[prevId].children.push(id)
    prevId = id
  }

  return {
    nodes,
    rootId,
    curId: rootId,
    lastMainId: rootId,
  }
}

function deleteSubtree(nodes: Record<string, MoveNode>, id: string, curId: string): { nodes: Record<string, MoveNode>; curInside: boolean } {
  const next = { ...nodes }
  let curInside = false
  const stack = [id]
  while (stack.length > 0) {
    const k = stack.pop()!
    if (k === curId) curInside = true
    const n = next[k]
    if (!n) continue
    for (const c of n.children) stack.push(c)
    delete next[k]
  }
  return { nodes: next, curInside }
}

export function treeReducer(state: TreeState, action: TreeAction): TreeState {
  switch (action.type) {
    case 'INIT': {
      if (action.saved && action.saved.nodes[action.saved.rootId]) {
        return action.saved
      }
      return buildInitialTree(action.result)
    }

    case 'SELECT': {
      const n = state.nodes[action.id]
      if (!n) return state
      return {
        ...state,
        curId: n.id,
        lastMainId: n.isMain ? n.id : state.lastMainId,
      }
    }

    case 'PLAY_MOVE': {
      const cur = state.nodes[state.curId]
      if (!cur) return state
      const existingId = cur.children.find((cid) => state.nodes[cid]?.uci === action.uci)
      if (existingId) {
        const existing = state.nodes[existingId]
        return {
          ...state,
          curId: existingId,
          lastMainId: existing.isMain ? existingId : state.lastMainId,
        }
      }
      const id = action.id ?? nextId()
      const newNode: MoveNode = {
        id,
        fen: action.fen,
        san: action.san,
        uci: action.uci,
        parentId: cur.id,
        children: [],
        data: action.data ?? null,
        isMain: false,
        pending: !action.data,
      }
      return {
        ...state,
        nodes: {
          ...state.nodes,
          [cur.id]: { ...cur, children: [...cur.children, id] },
          [id]: newNode,
        },
        curId: id,
      }
    }

    case 'SET_DATA': {
      const n = state.nodes[action.id]
      if (!n) return state
      return {
        ...state,
        nodes: {
          ...state.nodes,
          [action.id]: { ...n, data: action.data, pending: false },
        },
      }
    }

    case 'SET_MAIN_MOVE': {
      const id = `m${action.ply}`
      const n = state.nodes[id]
      if (!n) return state
      return {
        ...state,
        nodes: {
          ...state.nodes,
          [id]: { ...n, data: action.data, pending: false },
        },
      }
    }

    case 'SYNC_MAIN_MOVES': {
      let changed = false
      const nextNodes = { ...state.nodes }
      for (const mv of action.moves) {
        const id = `m${mv.ply}`
        const n = nextNodes[id]
        if (n && (!n.data || n.pending)) {
          nextNodes[id] = { ...n, data: mv, pending: false }
          changed = true
        }
      }
      return changed ? { ...state, nodes: nextNodes } : state
    }

    case 'CLEAR_PENDING': {
      const n = state.nodes[action.id]
      if (!n) return state
      return {
        ...state,
        nodes: {
          ...state.nodes,
          [action.id]: { ...n, pending: false },
        },
      }
    }

    case 'DELETE_NODE': {
      const target = state.nodes[action.id]
      if (!target || target.isMain || !target.parentId) return state
      const parent = state.nodes[target.parentId]
      if (!parent) return state
      const { nodes: pruned, curInside } = deleteSubtree(state.nodes, action.id, state.curId)
      pruned[parent.id] = {
        ...parent,
        children: parent.children.filter((c) => c !== action.id),
      }
      const nextCur = curInside ? parent.id : state.curId
      const nextMain = pruned[nextCur]?.isMain ? nextCur : state.lastMainId
      return {
        ...state,
        nodes: pruned,
        curId: nextCur,
        lastMainId: pruned[nextMain] ? nextMain : state.rootId,
      }
    }

    case 'PREV': {
      const cur = state.nodes[state.curId]
      if (!cur?.parentId) return state
      const p = state.nodes[cur.parentId]
      if (!p) return state
      return {
        ...state,
        curId: p.id,
        lastMainId: p.isMain ? p.id : state.lastMainId,
      }
    }

    case 'NEXT': {
      const cur = state.nodes[state.curId]
      if (!cur || cur.children.length === 0) return state
      const nextId = cur.children[0]
      const n = state.nodes[nextId]
      if (!n) return state
      return {
        ...state,
        curId: n.id,
        lastMainId: n.isMain ? n.id : state.lastMainId,
      }
    }

    case 'START': {
      return {
        ...state,
        curId: state.rootId,
        lastMainId: state.rootId,
      }
    }

    case 'END': {
      let id = state.curId
      while (state.nodes[id]?.children.length > 0) {
        id = state.nodes[id].children[0]
      }
      const n = state.nodes[id]
      return {
        ...state,
        curId: id,
        lastMainId: n?.isMain ? id : state.lastMainId,
      }
    }

    case 'BACK_TO_GAME': {
      const target = state.nodes[state.lastMainId] ? state.lastMainId : state.rootId
      return { ...state, curId: target }
    }

    case 'JUMP_PLY': {
      const id = `m${action.ply}`
      if (!state.nodes[id]) return state
      return {
        ...state,
        curId: id,
        lastMainId: id,
      }
    }
  }
}
