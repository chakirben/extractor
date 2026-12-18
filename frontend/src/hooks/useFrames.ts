import { useCallback, useMemo, useReducer } from 'react'
import type { FrameItem } from '../api/types'

interface State {
  frames: FrameItem[] // always sorted by timestamp
  selected: Set<string>
  anchor: string | null // last clicked frame, for shift-range selection
}

type Action =
  | { type: 'add'; frames: FrameItem[]; select?: boolean }
  | { type: 'replace'; tempId: string; frame: FrameItem }
  | { type: 'remove'; ids: string[] }
  | { type: 'clear' }
  | { type: 'toggle'; id: string; range: boolean }
  | { type: 'selectAll' }
  | { type: 'deselectAll' }

const byTime = (a: FrameItem, b: FrameItem) => a.timestamp - b.timestamp || a.id.localeCompare(b.id)

function reducer(state: State, action: Action): State {
  switch (action.type) {
    case 'add': {
      const known = new Set(state.frames.map((f) => f.id))
      const fresh = action.frames.filter((f) => !known.has(f.id))
      return { ...state, frames: [...state.frames, ...fresh].sort(byTime) }
    }
    case 'replace': {
      const frames = state.frames.map((f) => (f.id === action.tempId ? action.frame : f)).sort(byTime)
      const selected = new Set(state.selected)
      if (selected.delete(action.tempId)) selected.add(action.frame.id)
      const anchor = state.anchor === action.tempId ? action.frame.id : state.anchor
      return { frames, selected, anchor }
    }
    case 'remove': {
      const ids = new Set(action.ids)
      const selected = new Set([...state.selected].filter((id) => !ids.has(id)))
      return {
        frames: state.frames.filter((f) => !ids.has(f.id)),
        selected,
        anchor: state.anchor && ids.has(state.anchor) ? null : state.anchor,
      }
    }
    case 'clear':
      return { frames: [], selected: new Set(), anchor: null }
    case 'toggle': {
      const selected = new Set(state.selected)
      if (action.range && state.anchor && state.anchor !== action.id) {
        const ids = state.frames.map((f) => f.id)
        const a = ids.indexOf(state.anchor)
        const b = ids.indexOf(action.id)
        if (a >= 0 && b >= 0) {
          const select = selected.has(state.anchor)
          for (const id of ids.slice(Math.min(a, b), Math.max(a, b) + 1)) {
            if (select) selected.add(id)
            else selected.delete(id)
          }
          return { ...state, selected, anchor: action.id }
        }
      }
      if (selected.has(action.id)) selected.delete(action.id)
      else selected.add(action.id)
      return { ...state, selected, anchor: action.id }
    }
    case 'selectAll':
      return { ...state, selected: new Set(state.frames.map((f) => f.id)) }
    case 'deselectAll':
      return { ...state, selected: new Set() }
  }
}

export function useFrames() {
  const [state, dispatch] = useReducer(reducer, { frames: [], selected: new Set<string>(), anchor: null })
  const actions = useMemo(
    () => ({
      add: (frames: FrameItem[]) => dispatch({ type: 'add', frames }),
      replace: (tempId: string, frame: FrameItem) => dispatch({ type: 'replace', tempId, frame }),
      remove: (ids: string[]) => dispatch({ type: 'remove', ids }),
      clear: () => dispatch({ type: 'clear' }),
      toggle: (id: string, range = false) => dispatch({ type: 'toggle', id, range }),
      selectAll: () => dispatch({ type: 'selectAll' }),
      deselectAll: () => dispatch({ type: 'deselectAll' }),
    }),
    [],
  )
  const isSelected = useCallback((id: string) => state.selected.has(id), [state.selected])
  return { ...state, ...actions, isSelected }
}

export type FramesApi = ReturnType<typeof useFrames>
