import { memo, useEffect, useMemo, useState } from 'react'
import {
  Canvas,
  Group,
  Paragraph as SkiaParagraph,
  Skia,
  rect,
  type FontWeight,
  type SkTypefaceFontProvider,
} from '@shopify/react-native-skia'
import { useDerivedValue } from 'react-native-reanimated'
import Text from '@/components/common/Text'
import { useTheme } from '@/store/theme/hook'
import { resolveLocalFontPath } from '@/core/theme/font'
import { setSpText } from '@/utils/pixelRatio'
import { getCurrentPositionMsShared } from '@/core/player/lyricClock'

/**
 * Skia 真逐字歌词行（路线 B）。
 *
 * 与旧的 LineWord（RN Text 双层 + 宽度裁剪 + 常数线性扫描）不同：
 * - 用 Skia Paragraph 布局出每个字符的精确字形 X 坐标（getRectsForRange）；
 * - 高亮 X 在 UI 线程 worklet 里按真实逐字时间轴（charStartMs）二分定位 + 线性插值，
 *   时间源 = lyricClock 的 UI 线程时钟（playProgress 每 200ms 同步 + 线性外推），
 *   严格跟着唱的字走，且 JS 线程停顿不再造成高亮冻结（不再走 JS RAF 驱动）。
 *
 * 布局策略：layout(4096) 强制单行左对齐（视觉行由 LyricWord 的断行测量保证放得下），
 * 画布宽 = 最后一个非空白字形的右边界（避免行尾空白把居中行整体拉偏），
 * 容器对齐（左/中/右）沿用外层 RN View 的 alignSelf，与旧行为一致。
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
      console.log('[逐字渲染] 自定义字体已加载', path)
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
}: SkiaWordLineProps) => {
  const theme = useTheme()

  // 主题自定义字体：与全局 Text 组件一致，读活动主题顶层的 'font-family'
  // （ActiveTheme 把 extInfo 摊平到顶层，值为 file:// URI）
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

  // 几何与两份段落：测量实例只用于取逐字 X，绘制用独立实例（避免复用已 layout 的段落）
  const geom = useMemo(() => {
    const fontSize = setSpText(size)
    const weight = parseWeight(fontWeight)
    const build = (color: string) => {
      // 原生 Make 按「参数个数」取值：传 (style, undefined) 会在 fromValue 处
      // 抛 "Value is undefined, expected an Object"，必须按有无 provider 分别调用
      const builder = provider
        ? Skia.ParagraphBuilder.Make({}, provider)
        : Skia.ParagraphBuilder.Make({})
      builder.pushStyle({
        color: Skia.Color(color),
        fontSize,
        ...(provider ? { fontFamilies: ['lx_custom_font'] } : null),
        ...(weight ? { fontStyle: { weight: weight as FontWeight } } : null),
        // ⚠️ TS 类型声明 halfLeading?: boolean，但 native 转换器（JsiSkTextStyle.h）
        // 用 asNumber() 读它，传 true 会抛 "Value is true, expected a number"；
        // Skia 层 setHalfLeading(bool)，非零数等价 true。类型断言是为绕过上游类型 bug。
        ...(lineHeight
          ? { heightMultiplier: lineHeight / fontSize, halfLeading: 1 as unknown as boolean }
          : null),
      })
      builder.addText(text)
      return builder.build()
    }
    const measurer = build('#000000')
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
    // 画布宽取最后一个非空白字形的右边界（行尾空白会把居中行整体拉偏）
    let width = 0
    for (let i = text.length - 1; i >= 0; i--) {
      if (/^\s$/.test(text[i])) continue
      const r = measurer.getRectsForRange(i, i + 1)[0]
      if (r) { width = r.x + r.width; break }
    }
    if (width <= 0) width = measurer.getLongestLine()
    console.log('[逐字渲染] 几何', JSON.stringify({
      text,
      size,
      fontSize,
      provider: provider ? 'custom' : 'system',
      width: Math.ceil(width) + 1,
      height: lineHeight ?? measurer.getHeight(),
      charX,
      charStartMs,
    }))
    return {
      charX,
      width: Math.ceil(width) + 1,
      height: lineHeight ?? measurer.getHeight(),
      base: build(unplayedColor),
      played: build(playedColor),
    }
  }, [text, size, fontWeight, lineHeight, unplayedColor, playedColor, provider])

  // 高亮裁剪右边界：UI 线程 worklet 直接读歌词时钟做二分 + 插值，
  // 不再注册到 JS RAF 驱动器（JS 线程停顿 2~4 帧时高亮曾随之冻结）
  const positionMs = getCurrentPositionMsShared()
  const clip = useDerivedValue(() => {
    const t = positionMs.value
    const times = charStartMs
    const xs = geom.charX
    const n = times.length
    let x = 0
    if (n > 0 && t > times[0]) {
      if (t >= lineEndTime) {
        x = geom.width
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
        const x1 = isLast ? geom.width : (xs[i + 1] ?? geom.width)
        if (t1 <= t0) {
          x = x1
        } else {
          const f = (t - t0) / (t1 - t0)
          x = x0 + f * (x1 - x0)
          if (x < 0) x = 0
          else if (x > geom.width) x = geom.width
        }
      }
    }
    return rect(0, 0, x, geom.height)
  })

  // 主题自定义字体尚在异步加载：先按普通歌词形态渲染（与 LyricWord 未测量态同策略）
  if (customFontPath && !provider) {
    return (
      <Text
        size={size}
        color={unplayedColor}
        style={{ fontWeight: fontWeight as '400', lineHeight }}
        textBreakStrategy="simple"
      >{text}</Text>
    )
  }

  // 行盒对齐沿用 LineWord 的做法：外层对齐由 LyricWord 的 alignSelf 容器处理不了
  // Canvas 自身尺寸 → 直接在 Canvas 上做 alignSelf
  const containerAlign = textAlign === 'center' ? 'center' : textAlign === 'right' ? 'flex-end' : 'flex-start'

  return (
    <Canvas style={{ width: geom.width, height: geom.height, alignSelf: containerAlign }}>
      <SkiaParagraph paragraph={geom.base} x={0} y={0} width={geom.width + 4} />
      {isActive && (
        <Group clip={clip}>
          <SkiaParagraph paragraph={geom.played} x={0} y={0} width={geom.width + 4} />
        </Group>
      )}
    </Canvas>
  )
})

export default memo(SkiaWordLine)
