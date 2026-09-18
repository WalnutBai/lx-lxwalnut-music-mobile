// 封面主色派生 —— 给播放详情背景的「蒙版层」提供着色基准。
//
// 消费方：`screens/PlayDetail/components/GradientBackground.tsx` 的「封面主色」蒙版预设
// （设置项 `playDetail.bgMaskStyle`，见 SettingPopup/settings/SettingBgMaskStyle.tsx）。
// 它**只**用这个色相/饱和度去给原始五档色板重新着色，不改任何不透明度或位置 ——
// 2026-09-18 那次「连同 7 层结构一起搬」的改法因无法归因而被整体回退，见
// doc/播放详情偏亮根因_参考渐变蒙版逆向.md 的「第十四轮更正」。
//
// 下载 / 解码 / 量化都在 `./coverAnalysis` 里，与 `useCoverLuminance`（顶部控件反色）
// **共用同一次分析**：两者盯的是同一张封面，共享同一次 MMCQ 结果
// （主色走参考 APK 风格评分，图标色仍取人口最大的 `.bodyTextColor`）。各写一份会让封面被下载两遍、解码两遍。
import { useEffect, useRef, useState } from 'react'
import { analyzeCover, getCachedCoverAnalysis } from './coverAnalysis'

/**
 * 返回封面主色的 hex（如 `#7a6fb0`）；尚未取到 / 取色失败时返回 undefined，
 * 调用方据此回落到内置固定色板。
 */
export default function useCoverPalette(picUrl?: string | null): string | undefined {
  // 命中缓存时首帧就有着色结果，避免蒙版先渲染一帧原始色板再切过去
  const [color, setColor] = useState<string | undefined>(
    () => getCachedCoverAnalysis(picUrl)?.dominantColor
  )
  const reqIdRef = useRef(0)

  useEffect(() => {
    if (!picUrl) {
      setColor(undefined)
      return
    }
    // 切歌未命中缓存先清空，避免沿用上一首的封面色把背景染成错误色相。
    setColor(getCachedCoverAnalysis(picUrl)?.dominantColor)
    const reqId = ++reqIdRef.current
    void analyzeCover(picUrl).then((result) => {
      if (reqId !== reqIdRef.current) return
      // 取不到主色时保持 undefined，调用方回落原始色板
      if (result?.dominantColor) setColor(result.dominantColor)
    })
  }, [picUrl])

  return color
}
