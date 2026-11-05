//
//
//
//
//
//
import { Animated } from 'react-native'

const immersiveCoverFadeProgress = new Animated.Value(0)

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
  if (next > 0) activateSubBackground()
  immersiveCoverFadeProgress.setValue(next)
}

let subBgActivated = false
const subBgListeners = new Set<() => void>()

const activateSubBackground = () => {
  if (subBgActivated) return
  subBgActivated = true
  for (const listener of subBgListeners) listener()
}

export const immersiveCoverFadeFromScroll = (
  position: number,
  offset: number,
  playerPageIndex: number
) => {
  const distance = Math.abs(position + offset - playerPageIndex)
  return distance >= 1 ? 1 : distance
}
