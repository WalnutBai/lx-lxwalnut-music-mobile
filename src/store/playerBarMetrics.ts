import { useSyncExternalStore } from 'react'

let barHeight = 0
const listeners = new Set<() => void>()

const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export const setMeasuredPlayerBarHeight = (height: number) => {
  const next = Math.max(0, Math.round(height))
  if (next === barHeight) return
  barHeight = next
  listeners.forEach((listener) => {
    listener()
  })
}

export const useMeasuredPlayerBarHeight = () =>
  useSyncExternalStore(
    subscribe,
    () => barHeight,
    () => barHeight
  )
