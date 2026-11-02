import { useSyncExternalStore } from 'react'

let transitioning = false
const listeners = new Set<() => void>()

const emit = () => {
  listeners.forEach((listener) => {
    listener()
  })
}

const subscribe = (listener: () => void): (() => void) => {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

const getSnapshot = (): boolean => transitioning

const getServerSnapshot = getSnapshot

export const setSlideUpPanelTransitioning = (next: boolean): void => {
  if (next === transitioning) return
  transitioning = next
  emit()
}

export const useSlideUpPanelTransitioning = (): boolean =>
  useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot)
