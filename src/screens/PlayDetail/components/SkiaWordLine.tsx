import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useState } from 'react'
import { View, type LayoutChangeEvent, type TextStyle } from 'react-native'
import {
  Skia,
  type FontWeight,
  type SkTypefaceFontProvider,
} from '@shopify/react-native-skia'
import Animated, { useAnimatedStyle, useDerivedValue } from 'react-native-reanimated'
import Text from '@/components/common/Text'
import { useTheme } from '@/store/theme/hook'
import { resolveLocalFontPath } from '@/core/theme/font'
import { setSpText } from '@/utils/pixelRatio'
import { getCurrentPositionMsShared } from '@/core/player/lyricClock'

/**
 * 真逐字歌词行（TextView 画字 + Skia 量尺 混合架构 v2）。
 *
 * 历史：v1（LineWord）= TextView 双层 + 常数线性扫（假渲染）；v2（Canvas 路线 B）= Skia
 * 画字 —— 断行位置来自隐藏 TextView 测量，但字形由 Skia 绘制，两引擎字体解析不同
 * （CJK 回退/字重映射/默认字体），导致逐字行与普通行断行观感永远对不上（"翻一行多一个字"）；
 * v3（TextView 画字 v1）= 渲染回归 TextView 但用外部 rnWidth 定宽 + bottom:0 裁剪 ——
 * 渲染容器比测量宽窄一丝时 TextView 流式重排会重新折行，行尾字坠到下一行（"普通行少一堆"）。
 *
 * 本版（v4）结构性堵死两类失效：
 * 1. 渲染层 100% 回归 RN Text（与普通歌词/LineWord 同引擎同字体同断行同行高），
 *    且每个视觉行 Text 显式锚定 width = ceil(测量行宽)+1 并 numberOfLines={1}
 *    —— 宽度 ≥ 自然宽，折行与省略号从构造上都不可能发生；
 * 2. Skia 只做后台量尺：Paragraph layout(4096) 取每字符 X（不渲染任何画布），
 *    按「TextView 自然宽 / Skia 墨迹宽」线性映射到 TextView 坐标系；遮罩宽由
 *    UI 线程 worklet 直读歌词时钟二分+插值驱动（JS 线程停顿不冻结高亮）。
 */

interface SkiaWordLineProps {
  text: string
  /** 每个字符开始演唱的绝对时刻（ms），长度必须 === text.length */
  charStartMs: number[]
  /** 整行唱完的绝对时刻（ms） */
  lineEndTime: number
  unplayedColor: string
  playedColor: string
  size: number
  textAlign: 'left' | 'center' | 'right' | undefined
  fontWeight?: string
  lineHeight?: number
  isActive?: boolean
  /** TextView 口径的本行自然宽（LyricWord 断行测量的 line.width / 滚动模式的整段自然宽）。
   *  未提供时先按自然排版渲染，测量回填后再切锚定形态。 */
  rnWidth?: number
  /** rnWidth 未知时的占位宽（滚动模式传 99999 超宽占位，保证单行不折）。 */
  fallbackWidth?: number
}

// 主题自定义字体 provider 的模块级缓存（同一时刻只有一个主题字体生效，单槽够用）
let cachedFontPath = ''
let cachedProvider: SkTypefaceFontProvider | null = null
let loadingPromise: Promise<SkTypefaceFontProvider | null> | null = null

const loadCustomFontProvider = (path: string): Promise<SkTypefaceFontProvider | null> => {
  if (cachedFontPath === path && cachedProvider) return Promise.resolve(cachedProvider)
  if (cachedFontPath === path && loadingPromise) return loadingPromise
  cachedFontPath = path
  loadingPromise = (async () => {
    try {
      const data = await Skia.Data.fromURI(`file://${path}`)
      const tf = Skia.Typeface.MakeFreeTypeFaceFromData(data)
      if (!tf) return null
      const provider = Skia.TypefaceFontProvider.Make()
      provider.registerFont(tf, 'lx_custom_font')
      cachedProvider = provider
      return provider
    } catch (err: unknown) {
      console.log('[SkiaWordLine] 自定义字体加载失败，回退系统字体:', err)
      return null
    }
  })()
  return loadingPromise
}

const parseWeight = (weight: string | undefined): number | null => {
  if (!weight) return null
  const n = Number(weight)
  return Number.isFinite(n) && n !== 400 ? n : null
}

const SkiaWordLine = memo(({
  text,
  charStartMs,
  lineEndTime,
  unplayedColor,
  playedColor,
  size,
  textAlign,
  fontWeight = '400',
  lineHeight,
  isActive = false,
  rnWidth,
  fallbackWidth,
}: SkiaWordLineProps) => {
  const theme = useTheme()

  // 主题自定义字体：与全局 Text 组件一致，读活动主题顶层的 'font-family'
  const customFontPath = useMemo(
    () => (theme['font-family'] ? resolveLocalFontPath(theme['font-family']) : ''),
    [theme],
  )

  const [provider, setProvider] = useState<SkTypefaceFontProvider | null>(null)

  useEffect(() => {
    if (!customFontPath) {
      setProvider(null)
      return
    }
    let live = true
    loadCustomFontProvider(customFontPath).then((p) => {
      if (live) setProvider(p)
    })
    return () => { live = false }
  }, [customFontPath])

  // 自测宽兜底（LineWord 验证过的模式）：onLayout 拿渲染 Text 的实际自然宽
  const [selfWidth, setSelfWidth] = useState(0)
  // ⚠️ 换文本/换字重立刻作废旧 selfWidth：实例被复用时 text 已变、selfWidth 还是上一句的宽，
  // 会拿旧宽当锚定渲染一帧（日志实证：死ぬの… 行拿到上一句 あんた… 的 209/210）。
  // fontWeight 同理：同文本 400→900 的亚像素宽度变化会被下方 0.5px 防抖吞掉
  // （与 LineWord 遮罩掉字同型，09-26 排查补齐）。
  useLayoutEffect(() => { setSelfWidth(0) }, [text, fontWeight])
  const handleTextLayout = useCallback((e: LayoutChangeEvent) => {
    const w = e.nativeEvent.layout.width
    if (w <= 0) return
    setSelfWidth((prev) => {
      // ⚠️ 回读守卫（09-26）：rnWidth 缺失时锚定宽 = ceil(prev)+1 会被写进 style width，
      // onLayout 回读到的就是这个自设宽（回读值恰 = 旧值+1，精确穿透下方 0.5px 防抖）
      // → 写回 → anchor 再 +1 → 再回读……正反馈死循环，实测 anchor 每帧 +1
      //（1696→1766+ 无限膨胀、[断行对比][逐字] 日志无限刷屏）。
      // 自锚定态（prev 已作为锚定在用）下的回读一律视为回声，只认非自锚定期的测量。
      if (prev > 0 && prev < 9000 && Math.abs(w - (Math.ceil(prev) + 1)) < 1.5) return prev
      return Math.abs(prev - w) > 0.5 ? w : prev
    })
  }, [])

  // Skia 量尺：只测每字符 X 与墨迹宽，不渲染。字体形态尽量贴近 TextView
  // （自定义主题字体 = 同一份 TTF 文件；系统字体两侧回退策略有差，靠宽度比映射抹平）。
  const geom = useMemo(() => {
    const fontSize = setSpText(size)
    const weight = parseWeight(fontWeight)
    // 原生 Make 按「参数个数」取值：传 (style, undefined) 会抛
    // "Value is undefined, expected an Object"，必须按有无 provider 分别调用
    const builder = provider
      ? Skia.ParagraphBuilder.Make({}, provider)
      : Skia.ParagraphBuilder.Make({})
    builder.pushStyle({
      color: Skia.Color('#000000'),
      fontSize,
      ...(provider ? { fontFamilies: ['lx_custom_font'] } : null),
      ...(weight ? { fontStyle: { weight: weight as FontWeight } } : null),
      // ⚠️ TS 类型声明 halfLeading?: boolean，但 native 转换器（JsiSkTextStyle.h）
      // 用 asNumber() 读它，传 true 会抛 "Value is true, expected a number"。
      ...(lineHeight
        ? { heightMultiplier: lineHeight / fontSize, halfLeading: 1 as unknown as boolean }
        : null),
    })
    builder.addText(text)
    const measurer = builder.build()
    measurer.layout(4096)
    // 逐字 X：单字符区间的字形包围盒左边界；空格等无字形时沿用前一个值
    const charX: number[] = []
    let prev = 0
    for (let i = 0; i < text.length; i++) {
      const r = measurer.getRectsForRange(i, i + 1)[0]
      const x = r ? r.x : prev
      charX.push(x)
      prev = x
    }
    // 墨迹宽取最后一个非空白字形的右边界
    let inkWidth = 0
    for (let i = text.length - 1; i >= 0; i--) {
      if (/^\s$/.test(text[i])) continue
      const r = measurer.getRectsForRange(i, i + 1)[0]
      if (r) { inkWidth = r.x + r.width; break }
    }
    if (inkWidth <= 0) inkWidth = measurer.getLongestLine()
    return { charX, inkWidth }
  }, [text, size, fontWeight, lineHeight, provider])

  // 渲染锚定宽：优先外部测量（测量层与渲染层同引擎，来值即用），onLayout 自测兜底。
  // ceil+1 保证 ≥ 自然宽：Text 既不会重新折行也不会省略号（v3 失败根因的结构性封堵）。
  // ⚠️ selfWidth 可能是滚动模式的 99999 占位宽（fallbackWidth 撑出来的 onLayout 值），
  // 绝不能当锚定用 —— 实测日志 anchor=100000 / ratio=538.3，高亮坐标系整个爆炸。占位宽一律视为未测量。
  const anchorWidth = rnWidth && rnWidth > 0 ? Math.ceil(rnWidth) + 1 : selfWidth > 0 && selfWidth < 9000 ? Math.ceil(selfWidth) + 1 : 0

  // Skia 墨迹坐标 → TextView 坐标系的线性映射比例
  const fullW = anchorWidth
  const ratio = fullW > 0 && geom.inkWidth > 0 ? fullW / geom.inkWidth : 1
  const scaledXs = useMemo(
    () => geom.charX.map((x) => x * ratio),
    [geom, ratio],
  )

  // 高亮裁剪宽：UI 线程 worklet 直读歌词时钟做二分 + 插值（时间源与 Canvas 版一致）
  const positionMs = getCurrentPositionMsShared()
  const clip = useDerivedValue(() => {
    const t = positionMs.value
    const times = charStartMs
    const xs = scaledXs
    const n = times.length
    let x = 0
    if (n > 0 && fullW > 0 && t > times[0]) {
      if (t >= lineEndTime) {
        x = fullW
      } else {
        // 二分找最后一个 times[i] <= t
        let lo = 0
        let hi = n - 1
        let i = 0
        while (lo <= hi) {
          const mid = (lo + hi) >> 1
          if (times[mid] <= t) { i = mid; lo = mid + 1 } else { hi = mid - 1 }
        }
        const t0 = times[i]
        const isLast = i === n - 1
        const t1 = isLast ? lineEndTime : times[i + 1]
        const x0 = xs[i] ?? 0
        const x1 = isLast ? fullW : (xs[i + 1] ?? fullW)
        if (t1 <= t0) {
          x = x1
        } else {
          const f = (t - t0) / (t1 - t0)
          x = x0 + f * (x1 - x0)
          if (x < 0) x = 0
          else if (x > fullW) x = fullW
        }
      }
    }
    return x
  })

  const maskStyle = useAnimatedStyle(() => ({ width: clip.value }))

  const textStyle: TextStyle = {
    textAlign,
    fontWeight: fontWeight as TextStyle['fontWeight'],
    lineHeight,
  }

  // 行盒对齐沿用 LineWord 的做法：外层对齐由 LyricWord 的 alignSelf 容器处理
  const containerAlign = textAlign === 'center' ? 'center' : textAlign === 'right' ? 'flex-end' : 'flex-start'

  const baseText = (
    <Text
      size={size}
      color={unplayedColor}
      style={[textStyle, fullW > 0 ? { width: fullW } : (fallbackWidth ? { width: fallbackWidth } : null)]}
      textBreakStrategy="simple"
      numberOfLines={1}
      onLayout={handleTextLayout}
    >{text}</Text>
  )

  // 锚定宽未知且无占位宽：先按自然排版渲染（测量回填下一帧切锚定形态）
  if (fullW <= 0 && !fallbackWidth) {
    return (
      <View style={{ alignSelf: containerAlign }}>
        {baseText}
      </View>
    )
  }

  return (
    <View style={{ position: 'relative', alignSelf: containerAlign }}>
      {baseText}
      {isActive && fullW > 0 && (
        <Animated.View
          pointerEvents="none"
          style={[{ position: 'absolute', left: 0, top: 0, overflow: 'hidden' }, maskStyle]}
        >
          {/* 遮罩层 Text 与底层同 props 同锚定宽：布局完全一致，仅由外层动画宽裁剪 */}
          <Text
            size={size}
            color={playedColor}
            style={[textStyle, { width: fullW }]}
            textBreakStrategy="simple"
            numberOfLines={1}
          >{text}</Text>
        </Animated.View>
      )}
    </View>
  )
})

export default memo(SkiaWordLine)
