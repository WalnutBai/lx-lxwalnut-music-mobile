import {
  createContext,
  useContext,
  useEffect,
  useReducer,
  useRef,
  useSyncExternalStore,
} from 'react'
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

export type WindowOrientation = 'vertical' | 'horizontal'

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

const orientationOf = (window: WindowMetrics): WindowOrientation =>
  window.width < window.height ? 'vertical' : 'horizontal'

const predictOtherSnapshot = (
  snap: DimensionsSnapshot,
  target: WindowOrientation
): DimensionsSnapshot => {
  const { window: win, screen } = snap
  const topInset = Math.max(0, StatusBar.currentHeight ?? 0)
  const targetScreen: WindowMetrics = {
    ...win,
    width: Math.max(screen.width, screen.height),
    height: Math.min(screen.width, screen.height),
  }
  if (target === 'vertical') {
    const bottomInset = Math.max(0, screen.height - win.height)
    return {
      window: {
        ...win,
        width: Math.max(1, screen.height),
        height: Math.max(1, screen.width - topInset - bottomInset),
      },
      screen: targetScreen,
    }
  }
  const portraitBottomInset = Math.max(0, screen.height - win.height - topInset)
  return {
    window: {
      ...win,
      width: Math.max(1, screen.height - topInset),
      height: Math.max(1, screen.width - portraitBottomInset),
    },
    screen: targetScreen,
  }
}

let snapshot = readSnapshot()
const orientationSnapshots: Partial<Record<WindowOrientation, DimensionsSnapshot>> = {}
let listening = false
const listeners = new Set<() => void>()

const recordOrientationSnapshot = () => {
  const key = orientationOf(snapshot.window)
  const existing = orientationSnapshots[key]
  if (
    !existing ||
    !isSameMetrics(existing.window, snapshot.window) ||
    !isSameMetrics(existing.screen, snapshot.screen)
  ) {
    orientationSnapshots[key] = snapshot
  }
}

recordOrientationSnapshot()

const getOrientationSnapshot = (orientation: WindowOrientation): DimensionsSnapshot => {
  const cached = orientationSnapshots[orientation]
  if (cached) return cached
  const predicted = predictOtherSnapshot(snapshot, orientation)
  orientationSnapshots[orientation] = predicted
  return predicted
}

export const getOrientationWindowMetrics = (orientation: WindowOrientation): WindowMetrics =>
  getOrientationSnapshot(orientation).window

export const getOrientationScreenMetrics = (orientation: WindowOrientation): WindowMetrics =>
  getOrientationSnapshot(orientation).screen

const notify = () => {
  for (const listener of listeners) listener()
}

const handleChange = () => {
  const next = readSnapshot()
  if (isSameMetrics(next.window, snapshot.window) && isSameMetrics(next.screen, snapshot.screen)) {
    return
  }
  snapshot = next
  recordOrientationSnapshot()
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
const getScreenSnapshot = () => snapshot.screen

const WindowMetricsContext = createContext<WindowMetrics | null>(null)
const WindowScreenContext = createContext<WindowMetrics | null>(null)
const OrientationActiveContext = createContext(true)

export const WindowMetricsProvider = WindowMetricsContext.Provider
export const WindowScreenProvider = WindowScreenContext.Provider
export const OrientationActiveProvider = OrientationActiveContext.Provider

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

export const useOrientationActive = (): boolean => useContext(OrientationActiveContext)

export const useWindowScreen = (): WindowMetrics => {
  const scoped = useContext(WindowScreenContext)
  const getScopedSnapshot = () => scoped as WindowMetrics
  return useSyncExternalStore(
    subscribe,
    scoped ? getScopedSnapshot : getScreenSnapshot,
    scoped ? getScopedSnapshot : getScreenSnapshot
  )
}

export interface PreloadedOrientationMetrics {
  vertical: WindowMetrics
  horizontal: WindowMetrics
  verticalScreen: WindowMetrics
  horizontalScreen: WindowMetrics
}

export const useOrientationMetrics = (): PreloadedOrientationMetrics => {
  const verticalSnap = getOrientationSnapshot('vertical')
  const horizontalSnap = getOrientationSnapshot('horizontal')
  const verticalRef = useRef(verticalSnap.window)
  const horizontalRef = useRef(horizontalSnap.window)
  const verticalScreenRef = useRef(verticalSnap.screen)
  const horizontalScreenRef = useRef(horizontalSnap.screen)
  const [, refresh] = useReducer((count: number) => count + 1, 0)

  useEffect(() => {
    let changed = false
    if (!isSameWindowMetrics(verticalRef.current, verticalSnap.window)) {
      verticalRef.current = verticalSnap.window
      changed = true
    } else verticalRef.current = verticalSnap.window
    if (!isSameWindowMetrics(horizontalRef.current, horizontalSnap.window)) {
      horizontalRef.current = horizontalSnap.window
      changed = true
    } else horizontalRef.current = horizontalSnap.window
    if (!isSameWindowMetrics(verticalScreenRef.current, verticalSnap.screen)) {
      verticalScreenRef.current = verticalSnap.screen
      changed = true
    } else verticalScreenRef.current = verticalSnap.screen
    if (!isSameWindowMetrics(horizontalScreenRef.current, horizontalSnap.screen)) {
      horizontalScreenRef.current = horizontalSnap.screen
      changed = true
    } else horizontalScreenRef.current = horizontalSnap.screen
    if (changed) refresh()
  }, [verticalSnap, horizontalSnap])

  return {
    vertical: verticalRef.current,
    horizontal: horizontalRef.current,
    verticalScreen: verticalScreenRef.current,
    horizontalScreen: horizontalScreenRef.current,
  }
}
