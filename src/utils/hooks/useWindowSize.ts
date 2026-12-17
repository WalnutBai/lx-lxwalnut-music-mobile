import { useMemo } from 'react'
import { useWindowDimensions } from 'react-native'

// 布局统一使用当前窗口的真实尺寸：小窗 / 分屏 / 全屏都会跟随窗口变化。
// 字号与图标的缩放仍由 pixelRatio.ts 基于设备屏幕尺寸计算，两者互不影响。
export default () => {
  const { width, height } = useWindowDimensions()
  return useMemo(() => ({ width, height }), [width, height])
}
