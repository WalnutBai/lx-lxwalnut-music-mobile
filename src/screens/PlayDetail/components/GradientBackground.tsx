import { memo, useCallback, useEffect, useRef, useState } from 'react'
import { Animated, Platform, StyleSheet, View } from 'react-native'
import Svg, { Defs, LinearGradient, RadialGradient, Rect, Stop } from 'react-native-svg'
import { useTheme } from '@/store/theme/hook'
import ImageBackground from '@/components/common/ImageBackground'
import BlurBackdropView from '@/components/BlurBackdropView'
import { defaultHeaders } from '@/components/common/Image'
import { useWindowSize } from '@/utils/hooks'

interface LayerItem {
  id: number
  pic: string
}

interface Rgb {
  r: number
  g: number
  b: number
}

const MAX_BACKGROUND_LAYERS = 3

/**
 * 真高斯模糊加渐变的两档视觉策略。两档共用同一条渲染链路（原生 `BlurBackdropView` 真高斯
 * + 一层垂直 `LinearGradient` 蒙版），差别只有两处：真高斯半径下限、垂直蒙版配色。
 *
 * - `brighten`（提亮档）：轻模糊 + 蒙版自上而下提亮（底部浅白 / 浅紫）
 * - `darken`（压暗档）：强模糊 + 蒙版自上而下压暗（灰紫暗调）
 *
 * 蒙版固定 5 个 stop，offset 恒为 [0, 0.22, 0.45, 0.7, 1]（自上而下），与下面数组一一对应。
 * **调手感直接改这张表即可**，这是两档唯一的参数入口。
 */
export type GaussianVariant = 'brighten' | 'darken'

interface GaussianVariantConfig {
  /** 真高斯半径下限（dp）。压暗档要更强的模糊，提亮档只需轻微模糊。 */
  minBlur: number
  /** 浅色主题下的垂直蒙版：`[颜色, 不透明度]`，自上而下 5 档 */
  lightThemeStops: readonly (readonly [string, number])[]
  /** 深色主题下的垂直蒙版：`[颜色, 不透明度]`，自上而下 5 档 */
  darkThemeStops: readonly (readonly [string, number])[]
}

const GAUSSIAN_STOP_OFFSETS = [0, 0.22, 0.45, 0.7, 1] as const

const GAUSSIAN_VARIANTS: Record<GaussianVariant, GaussianVariantConfig> = {
  // 提亮档：保持 2026-09-15 上线时的观感，数值未动。
  brighten: {
    minBlur: 6,
    lightThemeStops: [
      ['#B7B0C1', 0.72],
      ['#C9C2D1', 0.8],
      ['#E1DDE6', 0.92],
      ['#F1EFF3', 0.97],
      ['#FAF9FB', 0.99],
    ],
    darkThemeStops: [
      ['#45414D', 0.72],
      ['#615A68', 0.8],
      ['#88818E', 0.92],
      ['#B4AEB8', 0.97],
      ['#D5D1D8', 0.99],
    ],
  },
  // 压暗档：灰紫暗调。
  // 深色主题下前景是浅色文字，压暗后对比度反而更好；
  // 浅色主题下前景是深色文字，真压暗会把文字糊进背景，所以换成「中性灰紫中调」——
  // 比提亮档整体更暗更灰，但仍给深色文字留足对比度。
  darken: {
    minBlur: 20,
    lightThemeStops: [
      ['#8C8598', 0.7],
      ['#948DA0', 0.76],
      ['#9E97A9', 0.82],
      ['#A8A2B3', 0.86],
      ['#B2ACBD', 0.89],
    ],
    darkThemeStops: [
      ['#221F29', 0.8],
      ['#2C2834', 0.84],
      ['#38333F', 0.88],
      ['#443E4B', 0.91],
      ['#4F4857', 0.94],
    ],
  },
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
      if (![r, g, b].some(Number.isNaN)) return { r, g, b }
    }
  }
  const match = trimmed.match(/rgba?\(([^)]+)\)/)
  if (match) {
    const parts = match[1].split(',').map((part) => parseFloat(part))
    if (parts.length >= 3 && !parts.slice(0, 3).some(Number.isNaN)) {
      return { r: parts[0], g: parts[1], b: parts[2] }
    }
  }
  return { r: 255, g: 255, b: 255 }
}

const luminance = ({ r, g, b }: Rgb) => (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255
const toCssRgb = ({ r, g, b }: Rgb) =>
  `rgb(${Math.round(r)}, ${Math.round(g)}, ${Math.round(b)})`

const Layer = memo(
  ({ item, blur, washColor, washStops, trueGaussian, gaussianStops, rectWidth, rectHeight, onShown, onFailed }: {
    item: LayerItem
    blur: number
    washColor: string
    washStops: [number, number, number]
    trueGaussian: boolean
    /** 真高斯档位的垂直蒙版（来自 GAUSSIAN_VARIANTS，是模块级常量，引用稳定，不会击穿 memo） */
    gaussianStops: readonly (readonly [string, number])[]
    /** 渐变遮罩尺寸：必须传具体数值，不能用百分比，见下方 Rect 注释 */
    rectWidth: number | string
    rectHeight: number | string
    onShown: (id: number) => void
    onFailed: (id: number) => void
  }) => {
    const opacity = useRef(new Animated.Value(0)).current
    const gradientId = useRef(`pd-gradient-${item.id}`).current

    const handleLoad = useCallback(() => {
      console.log('[BLUR-TRACE] image-loaded', {
        layerId: item.id,
        mode: trueGaussian ? 'trueGaussianGradient' : 'gradient',
        blurRadius: blur,
        api: Platform.Version,
      })
      Animated.timing(opacity, {
        toValue: 1,
        duration: 350,
        useNativeDriver: true,
      }).start(({ finished }) => {
        if (finished) {
          console.log('[BLUR-TRACE] layer-shown', { layerId: item.id })
          onShown(item.id)
        }
      })
    }, [blur, item.id, onShown, opacity, trueGaussian])

    const handleError = useCallback(() => {
      console.log('[BLUR-TRACE] image-error', { layerId: item.id })
      onFailed(item.id)
    }, [item.id, onFailed])

    return (
      <Animated.View style={[styles.absolute, { opacity }]} pointerEvents="none">
        <BlurBackdropView
          blurRadius={blur}
          trueGaussian={trueGaussian}
          collapsable={false}
          style={styles.absolute}
          onBlurStateChange={(event) => {
            console.log('[BLUR-TRACE] native-state', {
              layerId: item.id,
              mode: trueGaussian ? 'trueGaussianGradient' : 'gradient',
              ...event.nativeEvent,
            })
          }}
        >
          <ImageBackground
            source={{ uri: item.pic, headers: defaultHeaders }}
            resizeMode="cover"
            blurRadius={(Platform.Version as unknown as number) >= 31 ? 0 : blur}
            imageStyle={trueGaussian ? styles.trueGaussianImage : undefined}
            style={styles.absolute}
            onLoad={handleLoad}
            onError={handleError}
          />
        </BlurBackdropView>
        <Svg width="100%" height="100%" style={styles.absolute}>
          <Defs>
            {trueGaussian ? (
              <LinearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
                {gaussianStops.map(([color, opacity], index) => (
                  <Stop
                    key={GAUSSIAN_STOP_OFFSETS[index]}
                    offset={GAUSSIAN_STOP_OFFSETS[index]}
                    stopColor={color}
                    stopOpacity={opacity}
                  />
                ))}
              </LinearGradient>
            ) : (
              <RadialGradient id={gradientId} cx="50%" cy="38%" r="82%" fx="50%" fy="38%">
                <Stop offset="0" stopColor={washColor} stopOpacity={washStops[0]} />
                <Stop offset="0.58" stopColor={washColor} stopOpacity={washStops[1]} />
                <Stop offset="1" stopColor={washColor} stopOpacity={washStops[2]} />
              </RadialGradient>
            )}
          </Defs>
          {/*
            这里必须用具体数值，不能用 width="100%" height="100%"。
            react-native-svg 的 VirtualView 把画布尺寸缓存在 canvasWidth/canvasHeight 字段里，
            百分比要经 relativeOnWidth/Height → getCanvasWidth/Height 读取该缓存，而缓存只在
            SvgView 的 prop setter 触发的 clearChildCache() 里失效。本组件被 memo 包裹且
            pic/blur/trueGaussian 在旋转时都不变，Svg 的 props 不会更新，onSizeChanged 也只
            invalidate() 重绘、不清子缓存 —— 于是遮罩会一直按旧方向的画布尺寸绘制
            （横屏切竖屏后只覆盖上半屏，下半屏露出未模糊未压暗的原图）。
            传数值走 NUMBER 分支（value * scale），不读画布缓存，旋转后能正确铺满。
          */}
          <Rect width={rectWidth} height={rectHeight} fill={`url(#${gradientId})`} />
        </Svg>
      </Animated.View>
    )
  }
)

export default memo(({ pic, blur, trueGaussian = false, variant = 'brighten' }: {
  pic: string
  blur: number
  trueGaussian?: boolean
  /** 真高斯模糊加渐变的档位，仅在 trueGaussian 为真时生效 */
  variant?: GaussianVariant
}) => {
  const theme = useTheme()
  const { width: winWidth, height: winHeight } = useWindowSize()
  const [layers, setLayers] = useState<LayerItem[]>(() => [{ id: 0, pic }])
  const idRef = useRef(0)

  const handlePicChange = useCallback((next: string) => {
    setLayers((previous) => {
      if (previous.length && previous[previous.length - 1].pic === next) return previous
      const nextLayers = [...previous, { id: ++idRef.current, pic: next }]
      const retainedLayers = nextLayers.length <= MAX_BACKGROUND_LAYERS
        ? nextLayers
        : [nextLayers[0], ...nextLayers.slice(-(MAX_BACKGROUND_LAYERS - 1))]
      console.log('[BLUR-TRACE] layer-queued', {
        layerId: retainedLayers[retainedLayers.length - 1].id,
        layerCount: retainedLayers.length,
        maxLayers: MAX_BACKGROUND_LAYERS,
      })
      return retainedLayers
    })
  }, [])

  useEffect(() => {
    handlePicChange(pic)
  }, [handlePicChange, pic])

  const handleShown = useCallback((id: number) => {
    setLayers((previous) => previous.filter((layer) => layer.id === id || layer.id > id))
  }, [])

  const handleFailed = useCallback((id: number) => {
    setLayers((previous) => previous.filter((layer) => layer.id !== id))
  }, [])

  const base = parseColor(theme['c-content-background'])
  const isLightTheme = luminance(base) > 0.55
  const washColor = isLightTheme ? '#FFFFFF' : toCssRgb(base)
  const washStops: [number, number, number] = isLightTheme
    ? [0.38, 0.16, 0.02]
    : [0.24, 0.1, 0.02]
  // 真高斯档位的垂直蒙版：先按档位取配置，再按主题取深浅两套配色。
  // GAUSSIAN_VARIANTS 是模块级常量表，取到的是稳定引用 —— 不会因为父组件重渲染而击穿 Layer 的 memo。
  const gaussianConfig = GAUSSIAN_VARIANTS[variant]
  const gaussianStops = isLightTheme ? gaussianConfig.lightThemeStops : gaussianConfig.darkThemeStops
  const effectiveBlur = trueGaussian ? Math.max(blur, gaussianConfig.minBlur) : Math.max(blur, 0)
  // 遮罩尺寸跟随窗口；窗口尺寸尚未就绪时退回百分比（仅启动早期可能出现）
  const rectWidth: number | string = winWidth > 0 ? winWidth : '100%'
  const rectHeight: number | string = winHeight > 0 ? winHeight : '100%'

  console.log('[BLUR-TRACE] background-mode', {
    mode: trueGaussian ? `trueGaussianGradient:${variant}` : 'gradient',
    api: Platform.Version,
    blurRadius: effectiveBlur,
    layerCount: layers.length,
  })

  return (
    <View style={styles.absolute} pointerEvents="none">
      <View style={[styles.absolute, { backgroundColor: washColor }]} />
      {layers.map((item) => (
        <Layer
          key={item.id}
          item={item}
          blur={effectiveBlur}
          washColor={washColor}
          washStops={washStops}
          trueGaussian={trueGaussian}
          gaussianStops={gaussianStops}
          rectWidth={rectWidth}
          rectHeight={rectHeight}
          onShown={handleShown}
          onFailed={handleFailed}
        />
      ))}
    </View>
  )
})

const styles = StyleSheet.create({
  absolute: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
  },
  trueGaussianImage: {
    transform: [{ scale: 1.35 }, { translateY: -48 }],
  },
})
