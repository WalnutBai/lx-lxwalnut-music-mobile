import { useCallback, useMemo, useRef, useState } from 'react'

interface SelectionState<T> {
  mode: boolean
  ids: T[]
  anchor: T | null
  target: T | null
}

export interface SelectionApi<T> {
  selectionMode: boolean
  selectedIds: T[]
  selectedSet: Set<T>
  anchorId: T | null
  targetId: T | null
  enter: (ids?: T[]) => void
  finish: () => void
  toggle: (id: T) => void
  isSelected: (id: T) => boolean
  replace: (ids: T[]) => void
  isRangeAvailable: (orderedIds: T[]) => boolean
  applyRange: (orderedIds: T[]) => void
  invert: (orderedIds: T[]) => void
  toggleSelectAll: (orderedIds: T[]) => void
  isAllSelected: (orderedIds: T[]) => boolean
  prune: (orderedIds: T[]) => void
}

const emptyState = <T>(): SelectionState<T> => ({
  mode: false,
  ids: [],
  anchor: null,
  target: null,
})

export default function useSelection<T>(): SelectionApi<T> {
  const [state, setState] = useState<SelectionState<T>>(emptyState)
  const stateRef = useRef(state)
  stateRef.current = state

  const update = useCallback((next: SelectionState<T>) => {
    stateRef.current = next
    setState(next)
  }, [])

  const enter = useCallback(
    (ids: T[] = []) => {
      update({
        mode: true,
        ids,
        anchor: ids[0] ?? null,
        target: null,
      })
    },
    [update]
  )

  const finish = useCallback(() => {
    update(emptyState<T>())
  }, [update])

  const replace = useCallback(
    (ids: T[]) => {
      update({
        mode: true,
        ids,
        anchor: ids[0] ?? null,
        target: null,
      })
    },
    [update]
  )

  const toggle = useCallback(
    (id: T) => {
      const current = stateRef.current
      const selecting = !current.ids.includes(id)
      const ids = selecting ? [...current.ids, id] : current.ids.filter((item) => item !== id)
      let anchor = current.anchor
      let target = current.target

      if (selecting) {
        if (anchor === null) {
          anchor = id
        } else if (anchor !== id) {
          anchor = target ?? anchor
          target = id
        }
      } else {
        if (target === id) target = null
        if (anchor === id) {
          anchor = target
          target = null
        }
      }

      update({ mode: true, ids, anchor, target })
    },
    [update]
  )

  const isSelected = useCallback((id: T) => state.ids.includes(id), [state.ids])

  const isRangeAvailable = useCallback(
    (orderedIds: T[]) => {
      const { anchor, target, ids } = state
      return (
        anchor !== null &&
        target !== null &&
        anchor !== target &&
        ids.includes(anchor) &&
        ids.includes(target) &&
        orderedIds.includes(anchor) &&
        orderedIds.includes(target)
      )
    },
    [state]
  )

  const applyRange = useCallback(
    (orderedIds: T[]) => {
      const { anchor, target, ids } = stateRef.current
      if (anchor === null || target === null) return
      if (!ids.includes(anchor) || !ids.includes(target)) return
      const anchorIndex = orderedIds.indexOf(anchor)
      const targetIndex = orderedIds.indexOf(target)
      if (anchorIndex < 0 || targetIndex < 0 || anchorIndex === targetIndex) return
      const range = Array.from(
        new Set(
          orderedIds.slice(
            Math.min(anchorIndex, targetIndex),
            Math.max(anchorIndex, targetIndex) + 1
          )
        )
      )
      const rangeSet = new Set(range)
      update({
        mode: true,
        ids: [...ids.filter((id) => !rangeSet.has(id)), ...range],
        anchor: null,
        target: null,
      })
    },
    [update]
  )

  const invert = useCallback(
    (orderedIds: T[]) => {
      const current = stateRef.current
      const visible = new Set(orderedIds)
      const selected = new Set(current.ids)
      const retained = current.ids.filter((id) => !visible.has(id))
      const flipped: T[] = []
      for (const id of new Set(orderedIds)) {
        if (selected.has(id)) continue
        flipped.push(id)
      }
      update({
        mode: true,
        ids: [...retained, ...flipped],
        anchor: null,
        target: null,
      })
    },
    [update]
  )

  const toggleSelectAll = useCallback(
    (orderedIds: T[]) => {
      if (!orderedIds.length) return
      const current = stateRef.current
      const visible = new Set(orderedIds)
      const selected = new Set(current.ids)
      const allSelected = orderedIds.every((id) => selected.has(id))
      if (allSelected) {
        update({
          mode: true,
          ids: current.ids.filter((id) => !visible.has(id)),
          anchor: null,
          target: null,
        })
      } else {
        const ids = [...current.ids]
        for (const id of visible) {
          if (!selected.has(id)) {
            ids.push(id)
            selected.add(id)
          }
        }
        update({
          mode: true,
          ids,
          anchor: orderedIds[0],
          target: orderedIds[orderedIds.length - 1],
        })
      }
    },
    [update]
  )

  const isAllSelected = useCallback(
    (orderedIds: T[]) => {
      if (!orderedIds.length) return false
      const selected = new Set(state.ids)
      return orderedIds.every((id) => selected.has(id))
    },
    [state.ids]
  )

  const prune = useCallback(
    (orderedIds: T[]) => {
      const current = stateRef.current
      if (!current.mode) return
      const visible = new Set(orderedIds)
      const ids = current.ids.filter((id) => visible.has(id))
      const anchor = current.anchor !== null && visible.has(current.anchor) ? current.anchor : null
      const target = current.target !== null && visible.has(current.target) ? current.target : null
      if (
        ids.length === current.ids.length &&
        anchor === current.anchor &&
        target === current.target
      ) {
        return
      }
      update({ ...current, ids, anchor, target })
    },
    [update]
  )

  const selectedSet = useMemo(() => new Set(state.ids), [state.ids])

  return {
    selectionMode: state.mode,
    selectedIds: state.ids,
    selectedSet,
    anchorId: state.anchor,
    targetId: state.target,
    enter,
    finish,
    toggle,
    isSelected,
    replace,
    isRangeAvailable,
    applyRange,
    invert,
    toggleSelectAll,
    isAllSelected,
    prune,
  }
}
