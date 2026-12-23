import { useEffect, useState } from 'react'
import { AccessibilityInfo, AppState } from 'react-native'

// 2026-12-03: ported from Q-music (simplified — no glass performance mode here).
// Global shared "reduce motion" state so many controls don't each register system
// listeners. Treated as reduced until the first query completes, honoring the
// system's "remove animations" preference from the start.
let reduced = true
let initialized = false
const listeners = new Set<(value: boolean) => void>()

const setReduced = (value: boolean) => {
  if (reduced == value) return
  reduced = value
  for (const listener of listeners) listener(value)
}

const init = () => {
  if (initialized) return
  initialized = true
  let revision = 0
  const refresh = () => {
    const current = ++revision
    void AccessibilityInfo.isReduceMotionEnabled()
      .then((value) => {
        if (current == revision) setReduced(value)
      })
      .catch(() => {})
  }
  AccessibilityInfo.addEventListener('reduceMotionChanged', (value) => {
    ++revision
    setReduced(value)
  })
  // Some systems don't dispatch the event when changed in the background; re-check on
  // foreground.
  AppState.addEventListener('change', (state) => {
    if (state == 'active') refresh()
  })
  refresh()
}

/** True when animations should run (system reduce-motion is off). */
export const useInteractionMotion = () => {
  const [value, setValue] = useState(reduced)
  useEffect(() => {
    init()
    listeners.add(setValue)
    setValue(reduced)
    return () => {
      listeners.delete(setValue)
    }
  }, [])
  return !value
}
