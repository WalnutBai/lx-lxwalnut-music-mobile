import commonState from '@/store/common/state'
import settingState from '@/store/setting/state'

let handler: (() => void) | null = null
const listeners = new Set<(active: boolean) => void>()

export function isMylistPageActive() {
  return commonState.navActiveId === 'nav_my_playlist'
}

export function setMylistBackHandler(h: (() => void) | null) {
  handler = h
  for (const listener of listeners) listener(h !== null)
}

export function getMylistBackHandler() {
  return handler
}

export function subscribeMylistDetail(listener: (active: boolean) => void) {
  listeners.add(listener)
  listener(handler !== null)
  return () => listeners.delete(listener)
}
