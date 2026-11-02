import { useSyncExternalStore, type ReactNode } from 'react'

const slots: Record<string, ReactNode | null> = {}
const centerSlots: Record<string, ReactNode | null> = {}
const listeners = new Set<() => void>()

const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

const emit = () => {
  listeners.forEach((listener) => {
    listener()
  })
}

export const setHeaderActions = (navId: string, node: ReactNode | null) => {
  if (slots[navId] === node) return
  slots[navId] = node
  emit()
}

export const useHeaderActions = (navId: string): ReactNode | null =>
  useSyncExternalStore(
    subscribe,
    () => slots[navId] ?? null,
    () => slots[navId] ?? null
  )

export const setHeaderCenter = (navId: string, node: ReactNode | null) => {
  if (centerSlots[navId] === node) return
  centerSlots[navId] = node
  emit()
}

export const useHeaderCenter = (navId: string): ReactNode | null =>
  useSyncExternalStore(
    subscribe,
    () => centerSlots[navId] ?? null,
    () => centerSlots[navId] ?? null
  )
