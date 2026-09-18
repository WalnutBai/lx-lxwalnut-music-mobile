import { useMemo } from 'react'
import { useTheme } from '@/store/theme/hook'
import useCoverPalette from './useCoverPalette'
import { tintPageBase } from '@/core/bgTune'

/**
 * 半屏详情页（歌单 / 歌手 / 专辑）的**页面底色**：主题底色混入少量封面主色。
 *
 * 为什么需要：这三页的头部是「高斯模糊封面渐变」，渐变末端必须收敛到与页面容器底边
 * **完全同色**，否则交接处会露出一条色差硬边。而主题底色是纯白（`c-main-background`），
 * 于是这个契约就把底部锁死成一片死白 —— 与上方还在渐变的部分相比，肉眼是一条割裂带。
 *
 * 做法：把页面底色本身混入少量封面主色（比例见 `core/bgTune.ts` 的 `PAGE_BASE_TINT_RATIO`），
 * 让**头部渐变的收敛终点**与**页面容器的底色**都取这个值 ——
 * 交接处零色差，同时底色不再是纯白，观感变成「封面化开成一片柔和的淡底」。
 *
 * ⚠️ 同一个页面凡是消费页面底色的地方都必须取这个 hook 的返回值，不要各写一份 ——
 * 只要有一处仍用 `theme['c-main-background']`，那里就会出现色差硬边。
 *
 * ⚠️ 封面主色未取到（首帧 / 取色失败）时回落主题底色，退化为原来的行为。
 * `useCoverPalette` 底层 `analyzeCover` 有模块级缓存 + 在途去重，同页多处调用只分析一次。
 */
export default function useDetailPageBaseColor(picUrl?: string | null): string {
  const theme = useTheme()
  const coverColor = useCoverPalette(picUrl)
  return useMemo(
    () => tintPageBase(theme['c-main-background'], coverColor),
    [theme, coverColor]
  )
}
