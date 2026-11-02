
import { useEffect, useState } from 'react'
import type { BgTuneParams } from './bgTune'

let preview: BgTuneParams | null = null
const listeners = new Set<() => void>()

export const getBgTunePreview = () => preview

export const setBgTunePreview = (next: BgTuneParams | null) => {
  if (preview === next) return
  preview = next
  Array.from(listeners).forEach((listener) => listener())
}

const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export const useBgTunePreview = (): BgTuneParams | null => {
  const [value, setValue] = useState(preview)

  useEffect(() => {
    setValue(preview)
    return subscribe(() => {
      setValue(preview)
    })
  }, [])

  return value
}
