//
//
//
//
//
//
import { Animated } from 'react-native'

export const immersiveCoverFadeProgress = new Animated.Value(0)

export const immersiveLayerOpacity = immersiveCoverFadeProgress.interpolate({
  inputRange: [0, 1],
  outputRange: [1, 0],
  extrapolate: 'clamp',
})

let lastProgress = -1

export const setImmersiveCoverFadeProgress = (value: number) => {
  const next = value <= 0 ? 0 : value >= 1 ? 1 : value
  if (next === lastProgress) return
  lastProgress = next
  immersiveCoverFadeProgress.setValue(next)
}

export const immersiveCoverFadeFromScroll = (
  position: number,
  offset: number,
  playerPageIndex: number
) => {
  const distance = Math.abs(position + offset - playerPageIndex)
  return distance >= 1 ? 1 : distance
}
