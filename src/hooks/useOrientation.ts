import { useEffect, useState } from 'react'
import { Dimensions } from 'react-native'


export type Orientation = 'vertical' | 'horizontal'

const readOrientation = (): Orientation => {
  const { width, height } = Dimensions.get('window')
  return width < height ? 'vertical' : 'horizontal'
}

let orientation: Orientation = readOrientation()

const listeners = new Set<(value: Orientation) => void>()

const setOrientation = (next: Orientation) => {
  if (next === orientation) return
  orientation = next
  for (const listener of listeners) listener(next)
}

Dimensions.addEventListener('change', ({ window }) => {
  if (!window.width || !window.height) return
  setOrientation(window.width < window.height ? 'vertical' : 'horizontal')
})

export function useListenOrientationChange() {
  useEffect(() => {
    setOrientation(readOrientation())
  }, [])
}

export default function useOrientation(): Orientation {
  const [value, setValue] = useState(orientation)

  useEffect(() => {
    listeners.add(setValue)
    setValue(orientation)
    return () => {
      listeners.delete(setValue)
    }
  }, [])

  return value
}
