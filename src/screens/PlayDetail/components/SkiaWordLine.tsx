import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useState } from 'react'
import { View, type LayoutChangeEvent, type TextStyle } from 'react-native'
import { Skia, type FontWeight, type SkTypefaceFontProvider } from '@shopify/react-native-skia'
import Animated, { useAnimatedStyle, useDerivedValue } from 'react-native-reanimated'
import Text from '@/components/common/Text'
import { useTheme } from '@/store/theme/hook'
import { resolveLocalFontPath } from '@/core/theme/font'
import { setSpText } from '@/utils/pixelRatio'
import { getCurrentPositionMsShared } from '@/core/player/lyricClock'

interface SkiaWordLineProps {
  text: string
  charStartMs: number[]
  lineEndTime: number
  unplayedColor: string
  playedColor: string
  size: number
  textAlign: 'left' | 'center' | 'right' | undefined
  fontWeight?: string
  lineHeight?: number
  isActive?: boolean
  rnWidth?: number
  fallbackWidth?: number
}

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
      console.log('[LYRIC][word_line] custom_font_load_failed, fallback to system font:', err)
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

const SkiaWordLine = memo(
  ({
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

    const customFontPath = useMemo(
      () => (theme['font-family'] ? resolveLocalFontPath(theme['font-family']) : ''),
      [theme]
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
      return () => {
        live = false
      }
    }, [customFontPath])

    const [selfWidth, setSelfWidth] = useState(0)
    useLayoutEffect(() => {
      setSelfWidth(0)
    }, [text, fontWeight])
    const handleTextLayout = useCallback((e: LayoutChangeEvent) => {
      const w = e.nativeEvent.layout.width
      if (w <= 0) return
      setSelfWidth((prev) => {
        if (prev > 0 && prev < 9000 && Math.abs(w - (Math.ceil(prev) + 1)) < 1.5) return prev
        return Math.abs(prev - w) > 0.5 ? w : prev
      })
    }, [])

    const geom = useMemo(() => {
      const fontSize = setSpText(size)
      const weight = parseWeight(fontWeight)
      const builder = provider
        ? Skia.ParagraphBuilder.Make({}, provider)
        : Skia.ParagraphBuilder.Make({})
      builder.pushStyle({
        color: Skia.Color('#000000'),
        fontSize,
        ...(provider ? { fontFamilies: ['lx_custom_font'] } : null),
        ...(weight ? { fontStyle: { weight: weight as FontWeight } } : null),
        ...(lineHeight
          ? { heightMultiplier: lineHeight / fontSize, halfLeading: 1 as unknown as boolean }
          : null),
      })
      builder.addText(text)
      const measurer = builder.build()
      measurer.layout(4096)
      const charX: number[] = []
      let prev = 0
      for (let i = 0; i < text.length; i++) {
        const r = measurer.getRectsForRange(i, i + 1)[0]
        const x = r ? r.x : prev
        charX.push(x)
        prev = x
      }
      let inkWidth = 0
      for (let i = text.length - 1; i >= 0; i--) {
        if (/^\s$/.test(text[i])) continue
        const r = measurer.getRectsForRange(i, i + 1)[0]
        if (r) {
          inkWidth = r.x + r.width
          break
        }
      }
      if (inkWidth <= 0) inkWidth = measurer.getLongestLine()
      return { charX, inkWidth }
    }, [text, size, fontWeight, lineHeight, provider])

    const anchorWidth =
      rnWidth && rnWidth > 0
        ? Math.ceil(rnWidth) + 1
        : selfWidth > 0 && selfWidth < 9000
          ? Math.ceil(selfWidth) + 1
          : 0

    const fullW = anchorWidth
    const ratio = fullW > 0 && geom.inkWidth > 0 ? fullW / geom.inkWidth : 1
    const scaledXs = useMemo(() => geom.charX.map((x) => x * ratio), [geom, ratio])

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
          let lo = 0
          let hi = n - 1
          let i = 0
          while (lo <= hi) {
            const mid = (lo + hi) >> 1
            if (times[mid] <= t) {
              i = mid
              lo = mid + 1
            } else {
              hi = mid - 1
            }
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

    const containerAlign =
      textAlign === 'center' ? 'center' : textAlign === 'right' ? 'flex-end' : 'flex-start'

    const baseText = (
      <Text
        size={size}
        color={unplayedColor}
        style={[
          textStyle,
          fullW > 0 ? { width: fullW } : fallbackWidth ? { width: fallbackWidth } : null,
        ]}
        textBreakStrategy="simple"
        numberOfLines={1}
        onLayout={handleTextLayout}
      >
        {text}
      </Text>
    )

    if (fullW <= 0 && !fallbackWidth) {
      return <View style={{ alignSelf: containerAlign }}>{baseText}</View>
    }

    return (
      <View style={{ position: 'relative', alignSelf: containerAlign }}>
        {baseText}
        {isActive && fullW > 0 && (
          <Animated.View
            pointerEvents="none"
            style={[{ position: 'absolute', left: 0, top: 0, overflow: 'hidden' }, maskStyle]}
          >
            <Text
              size={size}
              color={playedColor}
              style={[textStyle, { width: fullW }]}
              textBreakStrategy="simple"
              numberOfLines={1}
            >
              {text}
            </Text>
          </Animated.View>
        )}
      </View>
    )
  }
)

export default memo(SkiaWordLine)
