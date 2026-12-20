import { createContext, useContext, useSyncExternalStore } from 'react'
import { Dimensions, StatusBar, unstable_batchedUpdates } from 'react-native'

export interface WindowMetrics {
  width: number
  height: number
  scale: number
  fontScale: number
}

interface DimensionsSnapshot {
  window: WindowMetrics
  screen: WindowMetrics
}

const cloneMetrics = (metrics: WindowMetrics): WindowMetrics => ({ ...metrics })

const isSameMetrics = (a: WindowMetrics, b: WindowMetrics) =>
  a.width === b.width &&
  a.height === b.height &&
  a.scale === b.scale &&
  a.fontScale === b.fontScale

export const isSameWindowMetrics = isSameMetrics

const readSnapshot = (): DimensionsSnapshot => ({
  window: cloneMetrics(Dimensions.get('window') as WindowMetrics),
  screen: cloneMetrics(Dimensions.get('screen') as WindowMetrics),
})

export type WindowOrientation = 'vertical' | 'horizontal'

const orientationMetrics: Partial<Record<WindowOrientation, WindowMetrics>> = {}

const recordOrientationMetrics = () => {
  const key: WindowOrientation = snapshot.window.width < snapshot.window.height
    ? 'vertical'
    : 'horizontal'
  const existing = orientationMetrics[key]
  if (!existing || !isSameMetrics(existing, snapshot.window)) {
    orientationMetrics[key] = snapshot.window
  }
}

const predictOppositeMetrics = (snap: DimensionsSnapshot): WindowMetrics => {
  const { window: win, screen } = snap
  const topInset = Math.max(0, StatusBar.currentHeight ?? 0)
  if (win.width < win.height) {
    const bottomInset = Math.max(0, screen.height - win.height - topInset)
    return {
      ...win,
      width: Math.max(1, screen.height - topInset),
      height: Math.max(1, screen.width - bottomInset),
    }
  }
  const bottomInset = Math.max(0, screen.width - win.height)
  return {
    ...win,
    width: Math.max(1, screen.width),
    height: Math.max(1, screen.height - topInset - bottomInset),
  }
}

let snapshot = readSnapshot()
recordOrientationMetrics()
let listening = false
const listeners = new Set<() => void>()

const notify = () => {
  for (const listener of listeners) listener()
}

const handleChange = () => {
  const next = readSnapshot()
  if (isSameMetrics(next.window, snapshot.window) && isSameMetrics(next.screen, snapshot.screen)) {
    return
  }
  snapshot = next
  recordOrientationMetrics()
  unstable_batchedUpdates(notify)
}

const subscribe = (listener: () => void) => {
  if (!listening) {
    listening = true
    Dimensions.addEventListener('change', handleChange)
  }
  listeners.add(listener)
  handleChange()
  return () => {
    listeners.delete(listener)
  }
}

const getSnapshot = () => snapshot
const getWindowSnapshot = () => snapshot.window

const WindowMetricsContext = createContext<WindowMetrics | null>(null)

export const WindowMetricsProvider = WindowMetricsContext.Provider

export const getOrientationWindowMetrics = (
  orientation: WindowOrientation
): WindowMetrics => {
  const cached = orientationMetrics[orientation]
  if (cached) return cached
  return predictOppositeMetrics(snapshot)
}

export const useDimensionsSnapshot = (): DimensionsSnapshot =>
  useSyncExternalStore(subscribe, getSnapshot, getSnapshot)

export const useWindowDimensions = (): WindowMetrics => {
  const scoped = useContext(WindowMetricsContext)
  const getScopedSnapshot = () => scoped as WindowMetrics
  return useSyncExternalStore(
    subscribe,
    scoped ? getScopedSnapshot : getWindowSnapshot,
    scoped ? getScopedSnapshot : getWindowSnapshot
  )
}
