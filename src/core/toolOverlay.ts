import { useEffect, useState } from 'react'

export type ToolPageKey = 'plugin' | 'theme' | 'download' | 'xiaoai' | 'setting'

let current: ToolPageKey | null = null
const listeners = new Set<(key: ToolPageKey | null) => void>()

export const openToolPage = (key: ToolPageKey) => {
  current = key
  for (const listener of listeners) listener(key)
}

export const closeToolPage = () => {
  current = null
  for (const listener of listeners) listener(null)
}

export const getToolPage = () => current

export const useToolPage = () => {
  const [key, setKey] = useState<ToolPageKey | null>(current)
  useEffect(() => {
    listeners.add(setKey)
    setKey(current)
    return () => {
      listeners.delete(setKey)
    }
  }, [])
  return key
}
