import { memo, useEffect, useRef, useState } from 'react'
import { Animated } from 'react-native'
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg'
import { useTheme } from '@/store/theme/hook'
import { defaultHeaders } from '@/components/common/Image'
import { getPlayDetailPalette, type PaletteInfo } from '@/core/playDetailPalette'
import { createStyle } from '@/utils/tools'

/**
 * QQ 风格封面主色渐变背景：从当前播放封面提取 2~3 个主色，
 * 与主题底色混合成"上浅下深"的柔和纵向渐变，替代原图直出 + 模糊。
 *
 * 主题兼容策略：浅色主题往白色方向混（QQ 纸感），深色主题往主题底色方向混
 * （椒盐式暗调氛围），保证前景文字/图标对比度不随封面变化失控。
 * 主色未就绪时渲染 null，由调用方把旧模糊背景垫在底层兜底。
 */

interface Rgb {
  r: number
  g: number
  b: number
}

const parseColor = (color: string): Rgb => {
  const trimmed = color.trim()
  if (trimmed.startsWith('#')) {
    let hex = trimmed.slice(1)
    if (hex.length === 3) hex = hex.split('').map((c) => c + c).join('')
    if (hex.length >= 6) {
      const r = parseInt(hex.slice(0, 2), 16)
      const g = parseInt(hex.slice(2, 4), 16)
      const b = parseInt(hex.slice(4, 6), 16)
      if (!Number.isNaN(r) && !Number.isNaN(g) && !Number.isNaN(b)) return { r, g, b }
    }
  }
  const m = trimmed.match(/rgba?\(([^)]+)\)/)
  if (m) {
    const parts = m[1].split(',').map((p) => parseFloat(p))
    if (parts.length >= 3 && parts.every((p) => !Number.isNaN(p))) {
      return { r: parts[0], g: parts[1], b: parts[2] }
    }
  }
  return { r: 255, g: 255, b: 255 }
}

const toHex = ({ r, g, b }: Rgb) => {
  const clamp = (v: number) => Math.max(0, Math.min(255, Math.round(v)))
  return `#${[r, g, b].map((v) => clamp(v).toString(16).padStart(2, '0')).join('').toUpperCase()}`
}

const mix = (a: Rgb, b: Rgb, ratioB: number): Rgb => ({
  r: a.r + (b.r - a.r) * ratioB,
  g: a.g + (b.g - a.g) * ratioB,
  b: a.b + (b.b - a.b) * ratioB,
})

const luminance = ({ r, g, b }: Rgb) => (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255

export default memo(({ pic }: { pic: string }) => {
  const theme = useTheme()
  const [palette, setPalette] = useState<PaletteInfo | null>(null)
  const fade = useRef(new Animated.Value(0)).current
  const gradientId = useRef(`pd-palette-${Math.random().toString(36).slice(2)}`).current

  useEffect(() => {
    let alive = true
    setPalette(null)
    fade.setValue(0)
    void getPlayDetailPalette(pic, defaultHeaders).then((info) => {
      if (!alive || !info) return
      setPalette(info)
    })
    return () => {
      alive = false
    }
  }, [pic, fade])

  useEffect(() => {
    if (!palette) return
    Animated.timing(fade, {
      toValue: 1,
      duration: 250,
      useNativeDriver: true,
    }).start()
  }, [palette, fade])

  if (!palette) return null

  // 浅色主题混白（QQ 纸感），深色主题混主题底色（暗调氛围），保持前景对比度稳定
  const base = parseColor(theme['c-content-background'])
  const isLightTheme = luminance(base) > 0.55
  const target: Rgb = isLightTheme ? { r: 255, g: 255, b: 255 } : base
  const [ratioTop, ratioMid, ratioBottom] = isLightTheme ? [0.88, 0.8, 0.72] : [0.82, 0.72, 0.62]

  // 主色按亮度降序排（最亮的在顶部），不足 3 个时用平均色补位
  const sorted = [...palette.colors].sort((a, b) => luminance(parseColor(b)) - luminance(parseColor(a)))
  const c0 = parseColor(sorted[0] ?? palette.average)
  const c1 = parseColor(sorted[1] ?? sorted[0] ?? palette.average)
  const c2 = parseColor(sorted[2] ?? sorted[1] ?? sorted[0] ?? palette.average)

  const topColor = toHex(mix(c0, target, ratioTop))
  const midColor = toHex(mix(c1, target, ratioMid))
  const bottomColor = toHex(mix(c2, target, ratioBottom))

  return (
    // 不透明渐变完整替换背景（theme.picOpacity 只作用于旧模糊背景层，
    // 避免低不透明度时把底下待替换的模糊原图透出来）
    <Animated.View style={[styles.root, { opacity: fade }]}>
      <Svg width="100%" height="100%">
        <Defs>
          <LinearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor={topColor} />
            <Stop offset="0.55" stopColor={midColor} />
            <Stop offset="1" stopColor={bottomColor} />
          </LinearGradient>
        </Defs>
        <Rect width="100%" height="100%" fill={`url(#${gradientId})`} />
      </Svg>
    </Animated.View>
  )
})

const styles = createStyle({
  root: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
  },
})
