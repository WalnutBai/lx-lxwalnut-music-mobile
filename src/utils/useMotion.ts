import { useEffect, useState } from 'react'
import { AccessibilityInfo, AppState } from 'react-native'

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
  AppState.addEventListener('change', (state) => {
    if (state == 'active') refresh()
  })
  refresh()
}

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
