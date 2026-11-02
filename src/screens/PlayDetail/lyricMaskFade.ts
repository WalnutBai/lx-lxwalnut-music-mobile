//
//
//
import { Animated } from 'react-native'

export const lyricMaskFadeProgress = new Animated.Value(0)

let lastProgress = 0

export const setLyricMaskFadeProgress = (value: number) => {
  const next = value <= 0 ? 0 : value >= 1 ? 1 : value
  if (next === lastProgress) return
  lastProgress = next
  lyricMaskFadeProgress.setValue(next)
}

export const lyricMaskProgressFromScroll = (
  position: number,
  offset: number,
  lyricPageIndex: number
) => {
  const distance = Math.abs(position + offset - lyricPageIndex)
  return distance >= 1 ? 0 : 1 - distance
}
