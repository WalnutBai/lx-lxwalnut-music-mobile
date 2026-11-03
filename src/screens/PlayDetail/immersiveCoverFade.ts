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

/** 沉浸封面的反向透明度：播放主页 0（隐藏），歌词/信息页 1（显示） */
export const coverBlurLayerOpacity = immersiveCoverFadeProgress.interpolate({
  inputRange: [0, 1],
  outputRange: [0, 1],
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

/*
  样式三的「副背景」是否已激活。

  样式三背景下层是 `GradientBackground`（真高斯 RenderEffect），上层 `MusicFreeBackground`
  是不透明黑底 + 封面。**播放主页时下层被整块盖住、一点也看不见**，但它每帧都在跑高斯；
  页面推入时 RNN 是把整个 content 做位移，这一层会被迫跟着每帧重算 → 转场直接卡住。

  所以它改成按需挂载：只有用户真的翻到歌词页 / 信息页（沉浸层开始淡出）时才挂上，
  播放主页与转场全程都不存在这一层。
*/
let subBgActivated = false
const subBgListeners = new Set<() => void>()

const activateSubBackground = () => {
  if (subBgActivated) return
  subBgActivated = true
  for (const listener of subBgListeners) listener()
}

export const isSubBackgroundActive = () => subBgActivated

export const subscribeSubBackground = (listener: () => void) => {
  subBgListeners.add(listener)
  return () => {
    subBgListeners.delete(listener)
  }
}

export const immersiveCoverFadeFromScroll = (
  position: number,
  offset: number,
  playerPageIndex: number
) => {
  const distance = Math.abs(position + offset - playerPageIndex)
  return distance >= 1 ? 1 : distance
}
