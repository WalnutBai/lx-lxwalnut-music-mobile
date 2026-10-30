// 封面主色派生 —— 给播放详情背景的「蒙版层」提供着色基准。
//
// 消费方：`screens/PlayDetail/components/GradientBackground.tsx` 的「封面主色」蒙版预设。
// 真值是布尔键 `playDetail.bgTint`（默认 true，见 config/defaultSetting.ts）：
// 播放页由 `screens/PlayDetail/index.tsx` 按它传 `maskStyleOverride` / `maskStyleFadeProgress`，
// `components/PageContent.tsx` 再合成 effective maskStyle；设置入口两处
// （SettingPopup/settings/SettingBgMaskStyle.tsx 与 Home 的 Theme/PlayDetailBgStyle.tsx）。
// ⚠️ 别再照 `playDetail.bgMaskStyle` 追这条链路：override 会把播放页的值整体挡回去，它只决定其余页面。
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
    /*
      ⚠️ 只在命中缓存时立刻换色；未命中**保留当前色**，等分析结果回来再切（2026-09-20 改）。

      原先这里无条件 `setColor(cached?.dominantColor)` —— 未命中缓存时先落成 undefined，
      蒙版于是先回落一趟原始色板，等分析完成再切到新主色：**换歌时连着跳两次颜色**
      （用户感知就是「颜色突然变浅、又突然变深」）。
      保留旧色的代价只是在新主色算出来之前（本地缓存命中时通常几十毫秒）沿用上一首的色相，
      而这段时间封面图本来就在做 350ms 交叉淡入，观感上远比跳两次自然。
      分析确实取不到主色时仍会走下面那次 `setColor(undefined)`，不会一直留着旧色。
    */
    const cached = getCachedCoverAnalysis(picUrl)?.dominantColor
    if (cached) setColor(cached)
    const reqId = ++reqIdRef.current
    void analyzeCover(picUrl).then((result) => {
      if (reqId !== reqIdRef.current) return
      // 取不到主色时回落原始色板
      setColor(result?.dominantColor)
    })
  }, [picUrl])

  return color
}
