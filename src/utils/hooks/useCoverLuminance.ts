// 封面亮度取色：用于播放详情页顶部控件跟随封面亮度反色。
// 封面亮 -> 深色图标（黑字）；封面暗 -> 浅色图标（白字）。
//
// ⚠️ 只在「模糊渐变」档（`playDetail.bgStyle === 'trueGaussianGradient'`）下反色。
// 2026-09-20 用户要求：反色只在模糊界面成立 —— 此时背景是封面主色化开的浅色底，
// 深图标 / 深字读得清；而「全局模糊」档（`bgStyle === 'global'`）背景是全局 / 自定义
// 背景图上叠全局模糊度，反色会跟用户自己选的那张图撞色、反而更看不清。
// ⇒ 非模糊渐变档直接返回 undefined，调用方（顶部控件 HeaderNew、歌词 useLyricColors）
// 一律回落到主题色，即反色这个特性出现之前的观感；顺带省掉全局模糊档下白下载解码一次封面。
//
// 真正的下载 / 解码 / 量化都在 `./coverAnalysis` 里，与 `useCoverPalette`
// （背景蒙版按封面色相着色）**共用同一次分析** —— 两者盯的是同一张封面，
// 各写一份会让封面被下载两遍、解码两遍（jpeg-js 纯 JS 解码，是最贵的一步）。
//
// 取色口径：`@vibrant/quantizer-mmcq` 量化后取「占比最大的自然色块」的 bodyTextColor
// （YIQ<150 -> 白字）。主色的评分修正只作用于背景蒙版，不改变这里的图标反色口径。
// 不取 node-vibrant 合成的 Vibrant 槽位——纯色/低饱和封面会被合成成中灰，导致白封面算出白图标（叠白背景看不见）。
import { useEffect, useRef, useState } from 'react'
import { useSettingValue } from '@/store/setting/hook'
import { analyzeCover, getCachedCoverAnalysis } from './coverAnalysis'

export default function useCoverLuminance(picUrl?: string | null): string | undefined {
  // 非「模糊渐变」档一律不反色（理由见文件头注释）
  const bgStyle = useSettingValue('playDetail.bgStyle')
  const inverted = bgStyle === 'trueGaussianGradient'
  // 命中缓存时首帧就是正确反色，避免先闪一帧主题色
  const [iconColor, setIconColor] = useState<string | undefined>(
    () => getCachedCoverAnalysis(picUrl)?.iconColor
  )
  const reqIdRef = useRef(0)

  useEffect(() => {
    // 不反色时不下载 / 不量化封面，直接把结果清成 undefined 让调用方用主题色
    if (!inverted || !picUrl) {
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
  }, [picUrl, inverted])

  // 在返回值上再挡一次：档位切换的同一帧就生效（effect 要等渲染完才跑），不留一帧旧反色
  return inverted ? iconColor : undefined
}
