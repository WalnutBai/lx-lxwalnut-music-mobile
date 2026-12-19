import { useSyncExternalStore } from 'react'
import { AppState } from 'react-native'
import { getRecommendationDayKey } from '@/core/dailyRecommendation'

const listeners = new Set<() => void>()
let subscription: ReturnType<typeof AppState.addEventListener> | undefined
let timer: ReturnType<typeof setTimeout> | undefined
let day: string

const refreshDay = () => {
  clearTimeout(timer)
  if (!listeners.size) return
  const now = new Date()
  const nextDay = new Date(now)
  nextDay.setHours(24, 0, 0, 0)
  timer = setTimeout(refreshDay, nextDay.getTime() - now.getTime())

  const current = getRecommendationDayKey(now)
  if (current === day) return
  day = current
  for (const listener of listeners) listener()
}

const subscribeRecommendationDay = (listener: () => void) => {
  listeners.add(listener)
  if (listeners.size === 1) {
    day = getRecommendationDayKey()
    subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') refreshDay()
    })
    refreshDay()
  }
  return () => {
    listeners.delete(listener)
    if (listeners.size) return
    clearTimeout(timer)
    subscription?.remove()
    subscription = undefined
  }
}

export const useRecommendationDay = () =>
  useSyncExternalStore(subscribeRecommendationDay, getRecommendationDayKey)
