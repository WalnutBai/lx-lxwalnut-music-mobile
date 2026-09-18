// 封面亮度取色：用于播放详情页顶部控件跟随封面亮度反色。
// 封面亮 -> 深色图标（黑字）；封面暗 -> 浅色图标（白字）。
//
// 真正的下载 / 解码 / 量化都在 `./coverAnalysis` 里，与 `useCoverPalette`
// （背景蒙版按封面色相着色）**共用同一次分析** —— 两者盯的是同一张封面，
// 各写一份会让封面被下载两遍、解码两遍（jpeg-js 纯 JS 解码，是最贵的一步）。
//
// 取色口径：`@vibrant/quantizer-mmcq` 量化后取「占比最大的自然色块」的 bodyTextColor
// （YIQ<150 -> 白字）。主色的评分修正只作用于背景蒙版，不改变这里的图标反色口径。
// 不取 node-vibrant 合成的 Vibrant 槽位——纯色/低饱和封面会被合成成中灰，导致白封面算出白图标（叠白背景看不见）。
import { useEffect, useRef, useState } from 'react'
import { analyzeCover, getCachedCoverAnalysis } from './coverAnalysis'

export default function useCoverLuminance(picUrl?: string | null): string | undefined {
  // 命中缓存时首帧就是正确反色，避免先闪一帧主题色
  const [iconColor, setIconColor] = useState<string | undefined>(
    () => getCachedCoverAnalysis(picUrl)?.iconColor
  )
  const reqIdRef = useRef(0)

  useEffect(() => {
    if (!picUrl) {
      setIconColor(undefined)
      return
    }
    // 切歌未命中缓存先回退主题色，避免沿用旧封面反色造成短暂误配。
    setIconColor(undefined)
    const reqId = ++reqIdRef.current
    void analyzeCover(picUrl).then((result) => {
      // 结果已回来但封面又换了：丢弃，避免把上一首的反色写上去
      if (reqId !== reqIdRef.current) return
      // 分析失败保持回退（undefined -> 调用方用主题色）
      setIconColor(result?.iconColor)
    })
  }, [picUrl])

  return iconColor
}
