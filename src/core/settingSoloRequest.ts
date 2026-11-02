export type SettingSoloKey = 'sourceTest'

let pending: SettingSoloKey | null = null
const listeners = new Set<() => void>()

export const subscribeSettingSolo = (listener: () => void) => {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export const requestSettingSolo = (key: SettingSoloKey) => {
  pending = key
  listeners.forEach((listener) => listener())
}

export const consumeSettingSolo = (): SettingSoloKey | null => {
  const key = pending
  pending = null
  return key
}
