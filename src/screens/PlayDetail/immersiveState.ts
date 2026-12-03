// 竖屏歌词沉浸状态的共享存储：Vertical 的 StyleOne/StyleTwo 写入，
// PlayDetail/index 读取——沉浸时 index 需要去掉 foliaBackground 取色层，
// 但 lyricImmersive 状态只存在于 Style 组件内部，故用这个带订阅的小存储打通。
let portraitLyricImmersive = false
const listeners = new Set<() => void>()

export const setPortraitLyricImmersive = (value: boolean) => {
  if (portraitLyricImmersive === value) return
  portraitLyricImmersive = value
  for (const listener of [...listeners]) listener()
}

export const getPortraitLyricImmersive = () => portraitLyricImmersive

export const subscribePortraitLyricImmersive = (listener: () => void) => {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}
