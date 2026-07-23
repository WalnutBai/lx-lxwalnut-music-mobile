import { makeMutable, cancelAnimation, withTiming, Easing, type SharedValue } from 'react-native-reanimated'

let currentPositionMsShared: SharedValue<number> | null = null

export function getCurrentPositionMsShared(): SharedValue<number> {
  if (!currentPositionMsShared) {
    currentPositionMsShared = makeMutable(0)
  }
  return currentPositionMsShared
}

const CLOCK_RUNWAY_MS = 60_000
const CLOCK_RESYNC_INTERVAL_MS = 5_000
const CLOCK_MAX_DRIFT_MS = 160
const CLOCK_CORRECTION_MS = 2_000

let isClockRunning = false
let clockRate = 1
let lastSyncTime = 0
let correctionUntil = 0

export function stopLyricClock(positionMs: number) {
  const positionShared = getCurrentPositionMsShared()
  cancelAnimation(positionShared)
  positionShared.value = positionMs
  isClockRunning = false
  lastSyncTime = 0
  correctionUntil = 0
}

export function syncLyricClock(positionMs: number, isPlay: boolean, rate: number) {
  if (!isPlay) {
    stopLyricClock(positionMs)
    return
  }

  const positionShared = getCurrentPositionMsShared()
  const now = Date.now()

  if (!isClockRunning) {
    cancelAnimation(positionShared)
    positionShared.value = positionMs
    positionShared.value = withTiming(
      positionMs + CLOCK_RUNWAY_MS * rate,
      {
        duration: CLOCK_RUNWAY_MS,
        easing: Easing.linear,
      },
    )
    isClockRunning = true
    clockRate = rate
    lastSyncTime = now
    correctionUntil = 0
    return
  }

  if (now < correctionUntil) return

  if (correctionUntil > 0) {
    correctionUntil = 0
    positionShared.value = withTiming(
      positionMs + CLOCK_RUNWAY_MS * rate,
      {
        duration: CLOCK_RUNWAY_MS,
        easing: Easing.linear,
      },
    )
    clockRate = rate
    lastSyncTime = now
    return
  }

  const rateChanged = Math.abs(rate - clockRate) > 0.001
  const shouldResync =
    rateChanged ||
    now - lastSyncTime >= CLOCK_RESYNC_INTERVAL_MS
  if (!shouldResync) return

  const drift = positionMs - positionShared.value
  if (Math.abs(drift) > CLOCK_MAX_DRIFT_MS) {
    positionShared.value = withTiming(
      positionMs + CLOCK_CORRECTION_MS * rate,
      {
        duration: CLOCK_CORRECTION_MS,
        easing: Easing.linear,
      },
    )
    clockRate = rate
    lastSyncTime = now
    correctionUntil = now + CLOCK_CORRECTION_MS
    return
  }

  positionShared.value = withTiming(
    positionMs + CLOCK_RUNWAY_MS * rate,
    {
      duration: CLOCK_RUNWAY_MS,
      easing: Easing.linear,
    },
  )
  clockRate = rate
  lastSyncTime = now
}