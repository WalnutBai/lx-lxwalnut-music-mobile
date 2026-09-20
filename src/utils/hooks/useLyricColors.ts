// 歌词配色：跟随「背景图」的明暗反色，解决「模糊后的灰背景 + 固定灰歌词」糊成一片的问题。
//
// 判定复用 `useCoverLuminance`（播放详情顶部控件的反色）—— 两者盯同一张图、共用
// `analyzeCover` 的同一次下载 / 解码 / 量化（见 `coverAnalysis` 顶部说明：各写一份
// 会让同一张图被下载两遍、jpeg 纯 JS 解码两遍，是最贵的一步）。
// 这里只做一层展开：把一个「可读色」拆成歌词需要的四档透明度（口径取自参考实现的
// textSecondary / activeTranslation / textTertiary）。
//
// ⚠️ 传入的必须是**背景实际在用的图**（`useBgPic()`），不是歌曲封面本身 ——
// 用户设了自定义背景图时歌词要跟那张图反色，跟封面反色会配错。
//
// 取色失败 / 首帧未命中缓存时返回 null，调用方回落原来的主题色（行为与改动前一致）。
import { useMemo } from 'react'
import useCoverLuminance from './useCoverLuminance'
import { luminance, parseColor, toCssRgba } from '@/utils/color'

export interface LyricColors {
  /** 当前播放行（满不透明） */
  active: string
  /** 未播行 */
  inactive: string
  /** 当前播放行的翻译 */
  activeTranslation: string
  /** 未播行的翻译 */
  inactiveTranslation: string
  /** 逐字歌词的「未播」底色 */
  wordUnplayed: string
}

export default function useLyricColors(picUrl?: string | null): LyricColors | null {
  const iconColor = useCoverLuminance(picUrl)
  return useMemo(() => {
    if (!iconColor) return null
    const rgb = parseColor(iconColor)
    // 反色结果本身就是「背景暗 -> 白字 / 背景亮 -> 黑字」，据此判断落在哪一侧
    const isLightText = luminance(rgb) > 0.5
    const rgba = (alpha: number) => toCssRgba(rgb, alpha)
    return {
      active: iconColor,
      inactive: rgba(isLightText ? 0.8 : 0.74),
      activeTranslation: rgba(isLightText ? 0.82 : 0.76),
      inactiveTranslation: rgba(isLightText ? 0.62 : 0.56),
      wordUnplayed: rgba(isLightText ? 0.44 : 0.38),
    }
  }, [iconColor])
}
