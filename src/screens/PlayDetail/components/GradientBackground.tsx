import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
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

/** 真高斯模糊的半径下限（dp）。提高下限以增强原生 RenderEffect 的模糊强度。 */
const GAUSSIAN_MIN_BLUR = 6

/** 浅色主题下的垂直蒙版：`[颜色, 不透明度]`，自上而下 5 档 */
const GAUSSIAN_STOPS_LIGHT: readonly (readonly [string, number])[] = [
  ['#B7B0C1', 0.72],
  ['#C9C2D1', 0.8],
  ['#E1DDE6', 0.92],
  ['#F1EFF3', 0.97],
  ['#FAF9FB', 0.99],
]

/** 深色主题下的垂直蒙版：`[颜色, 不透明度]`，自上而下 5 档 */
const GAUSSIAN_STOPS_DARK: readonly (readonly [string, number])[] = [
  ['#45414D', 0.72],
  ['#615A68', 0.8],
  ['#88818E', 0.92],
  ['#B4AEB8', 0.97],
  ['#D5D1D8', 0.99],
]

const GAUSSIAN_STOP_OFFSETS = [0, 0.22, 0.45, 0.7, 1] as const

/**
 * 当传入 endColor（半屏渐变接入页面背景色的场景）时使用的偏移分布。
 * 比默认分布收敛得更早：到 0.66 就已经是终点色，之后直到容器底边
 * 都是完全不透明的页面背景色。
 * 这样容器里的模糊图层（封面图）不管在哪个高度被裁断，它的边缘都会被
 * 这一层纯色盖死 —— 不会再出现「封面底边变成一条可见直线」的硬边。
 */
const GAUSSIAN_STOP_OFFSETS_WITH_END = [0, 0.14, 0.3, 0.5, 0.66, 1] as const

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
  ({ item, blur, washColor, washStops, trueGaussian, instant, gaussianStops, gaussianOffsets, rectWidth, rectHeight, onShown, onFailed }: {
    item: LayerItem
    blur: number
    washColor: string
    washStops: [number, number, number]
    trueGaussian: boolean
    /**
     * 立即呈现：图层初始不透明度直接给 1，不做淡入。
     * 歌手详情页这类「进入页面时背景就该已经就位」的场景开启，
     * 图片一解码完成即绘制，不必等 JS 动画回调，避免先看到纯色头部再看到背景突然淡入。
     */
    instant: boolean
    /** 真高斯档位的垂直蒙版（来自 GAUSSIAN_STOPS_* 模块级常量，引用稳定，不会击穿 memo） */
    gaussianStops: readonly (readonly [string, number])[]
    /** 与 gaussianStops 对应的偏移数组 */
    gaussianOffsets: readonly number[]
    /** 渐变遮罩尺寸：必须传具体数值，不能用百分比，见下方 Rect 注释 */
    rectWidth: number | string
    rectHeight: number | string
    onShown: (id: number) => void
    onFailed: (id: number) => void
  }) => {
    const opacity = useRef(new Animated.Value(instant ? 1 : 0)).current
    const gradientId = useRef(`pd-gradient-${item.id}`).current

    const handleLoad = useCallback(() => {
      console.log('[BLUR-TRACE] image-loaded', {
        layerId: item.id,
        mode: trueGaussian ? 'trueGaussianGradient' : 'gradient',
        blurRadius: blur,
        api: Platform.Version,
        instant,
      })
      if (instant) {
        // 图层一直是可见状态，这里只需回收旧图层，不播淡入
        console.log('[BLUR-TRACE] layer-shown', { layerId: item.id })
        onShown(item.id)
        return
      }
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
    }, [blur, instant, item.id, onShown, opacity, trueGaussian])

    const handleError = useCallback(() => {
      console.log('[BLUR-TRACE] image-error', { layerId: item.id })
      onFailed(item.id)
    }, [item.id, onFailed])

    // 记录图层容器的实际尺寸（模糊图和蒙版共用这个容器）。
    // 它必须等于 rectHeight（蒙版高度）：一旦容器比蒙版高，模糊图的底边就会
    // 露在蒙版之外，表现为「封面底边成了一条直线」。日志用于直接核对两者。
    const handleLayerLayout = useCallback((event: { nativeEvent: { layout: { width: number, height: number } } }) => {
      console.log('[BLUR-TRACE] layer-size', {
        layerId: item.id,
        width: Math.round(event.nativeEvent.layout.width),
        height: Math.round(event.nativeEvent.layout.height),
        rectWidth,
        rectHeight,
      })
    }, [item.id, rectHeight, rectWidth])

    return (
      <Animated.View
        style={[styles.absolute, { opacity }]}
        pointerEvents="none"
        onLayout={handleLayerLayout}
      >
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
        {/*
          Svg 自身的画布尺寸同样必须用确定数值，不能给 "100%"。
          给百分比时 bbWidth/bbHeight 要等原生测量完成才能解析，首帧解析出来是 0，
          于是蒙版整帧画不出来 —— 用户会先看到一张「裸露的模糊封面」，下一帧才变成渐变。
          配合 preserveAspectRatio="none"，让 viewBox 直接拉伸铺满容器：
          既不依赖父尺寸解析，也不会因为 viewBox 与容器宽高有零点几的舍入差而产生
          等比缩放（等比缩放会让蒙版缩不到容器底边，底部漏出一条未被覆盖的模糊图边缘）。
        */}
        <Svg
          width={rectWidth}
          height={rectHeight}
          preserveAspectRatio="none"
          style={styles.absolute}
        >
          <Defs>
            {trueGaussian ? (
              <LinearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
                {gaussianStops.map(([color, opacity], index) => (
                  <Stop
                    key={gaussianOffsets[index]}
                    offset={gaussianOffsets[index]}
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

export default memo(({ pic, blur, trueGaussian = false, height, endColor, opaque = false }: {
  pic: string
  blur: number
  trueGaussian?: boolean
  /**
   * 不透明模式：完全不渲染照片层与模糊层，只用一层不透明的纵向渐变盖满容器。
   * 用于歌手详情页 —— 画面上不会出现封面的人像轮廓，也不会在照片被裁断处留下直线边缘。
   */
  opaque?: boolean
  /**
   * 渐变遮罩的高度。不传时按窗口高度铺满（播放详情页）。
   * 歌手详情页这类「只占半屏」的用法必须传容器实际高度，否则遮罩按整屏高度绘制、
   * 超出部分被裁掉，渐变就走不到最后一档的终点色，和页面底色之间会出现断层。
   */
  height?: number
  /**
   * 渐变终点色。传入后，最后两档蒙版会平滑过渡到这个颜色并以完全不透明收尾，
   * 用于歌手详情页等「半屏渐变接入纯色列表背景」的场景，消除与页面背景色之间的硬边。
   */
  endColor?: string
}) => {
  const theme = useTheme()
  const { width: winWidth, height: winHeight } = useWindowSize()
  const [layers, setLayers] = useState<LayerItem[]>(() => [{ id: 0, pic }])
  const idRef = useRef(0)
  /*
    容器实测尺寸。蒙版的画布尺寸必须跟着「容器实际布局出来的宽高」走，不能只依赖窗口尺寸：
    横竖屏切换时 windowSizeTools 的更新要经过「外层的尺寸哨兵 onLayout → 异步取窗口尺寸 → 广播」
    这条链路，慢于本容器自身的 layout；只信窗口尺寸就会出现「蒙版还是旧方向的宽度」——
    表现为横屏后左边一半是渐变、右边一半露出没被压住的模糊原图。
    这里直接把容器 onLayout 的数值作为尺寸来源（窗口尺寸降级为未测量前的兜底）。
  */
  const [containerSize, setContainerSize] = useState({ width: 0, height: 0 })
  const handleContainerLayout = useCallback(
    (event: { nativeEvent: { layout: { width: number, height: number } } }) => {
      const { width, height: layoutHeight } = event.nativeEvent.layout
      setContainerSize((prev) =>
        prev.width === width && prev.height === layoutHeight ? prev : { width, height: layoutHeight }
      )
    },
    []
  )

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
  // 歌手详情页等需要「融入页面背景」的场景传入 endColor；
  // 此时用 endColor 作为底层占位色，让封面加载前的纯色区域和页面背景一致，
  // 避免用户先看到白色块再突然变成模糊渐变。
  const washColor = endColor ? endColor : (isLightTheme ? '#FFFFFF' : toCssRgb(base))
  const washStops: [number, number, number] = isLightTheme
    ? [0.38, 0.16, 0.02]
    : [0.24, 0.1, 0.02]
  // 真高斯档位的垂直蒙版：按主题取深浅两套配色。
  // GAUSSIAN_STOPS_* 是模块级常量，取到的是稳定引用 —— 不会因为父组件重渲染而击穿 Layer 的 memo。
  const gaussianStops: readonly (readonly [string, number])[] = useMemo(() => {
    const base = isLightTheme ? GAUSSIAN_STOPS_LIGHT : GAUSSIAN_STOPS_DARK
    if (!endColor) return base
    // 传入终点色时，从第 3 档开始滑向该颜色，并且从 0.66 起就已经是完全不透明的
    // 终点色（配 GAUSSIAN_STOP_OFFSETS_WITH_END 的 0.66 偏移）。
    // 于是容器下部 1/3 是一条纯色带：容器里模糊图层（封面图）的任何裁断边缘
    // 都被它盖死，不会再出现「封面底边成了一条直线」的硬边。
    return [
      base[0],
      base[1],
      [base[2][0], 0.9],
      [endColor, 0.96],
      [endColor, 1.0],
      [endColor, 1.0],
    ] as const
  }, [isLightTheme, endColor])
  const gaussianOffsets = useMemo(
    () => (endColor ? GAUSSIAN_STOP_OFFSETS_WITH_END : GAUSSIAN_STOP_OFFSETS),
    [endColor]
  )
  const effectiveBlur = trueGaussian ? Math.max(blur, GAUSSIAN_MIN_BLUR) : Math.max(blur, 0)
  // 遮罩尺寸优先级：容器实测 > 传入的 height > 窗口尺寸 > 百分比（仅启动早期可能出现）
  const rectWidth: number | string = containerSize.width > 0
    ? containerSize.width
    : winWidth > 0
      ? winWidth
      : '100%'
  const rectHeight: number | string = height && height > 0
    ? height
    : containerSize.height > 0
      ? containerSize.height
      : winHeight > 0
        ? winHeight
        : '100%'

  console.log('[BLUR-TRACE] background-mode', {
    mode: opaque ? 'opaqueGradient' : trueGaussian ? 'trueGaussianGradient' : 'gradient',
    api: Platform.Version,
    blurRadius: effectiveBlur,
    layerCount: layers.length,
    endColor: endColor ?? null,
    rectWidth,
    rectHeight,
    containerSize,
    winSize: `${winWidth}x${winHeight}`,
  })

  /*
    不透明模式（歌手详情页）：
    完全不走「照片 + 半透明蒙版」的混合，直接铺一层不透明的纵向渐变色块把照片整个盖死。
    照片层根本不参与渲染，所以画面上不会出现封面的人像轮廓；
    同时因为没有「图层被容器裁断」这件事，也就不存在任何直线边缘。
    终点色统一转成不透明 rgb —— 主题里的 c-main-background 可能是 rgba(...,0.8) 这类带透明度的值，
    直接拿来当渐变终点会让底部重新变成半透明，故丢弃其 alpha。
  */
  if (opaque) {
    const opaqueEnd = toCssRgb(parseColor(endColor || theme['c-main-background']))
    /*
      色号直接复用原来那套蒙版（GAUSSIAN_STOPS_*）的色阶 —— 原本的观感就是它给的，
      区别只在两处：
      1. 全部以完全不透明呈现（原来最上档只有 0.72，会把照片透出来）；
      2. 末尾多接一档「完全不透明的页面底色」，让头部底边和列表背景同色，不留分界。
    */
    const baseStops = isLightTheme ? GAUSSIAN_STOPS_LIGHT : GAUSSIAN_STOPS_DARK
    const opaqueStops: string[] = [...baseStops.map(([color]) => color), opaqueEnd]
    const opaqueOffsets = [0, 0.18, 0.38, 0.58, 0.78, 1]
    return (
      <View style={styles.absolute} pointerEvents="none" onLayout={handleContainerLayout}>
        <Svg width={rectWidth} height={rectHeight} preserveAspectRatio="none" style={styles.absolute}>
          <Defs>
            <LinearGradient id="pd-opaque-gradient" x1="0" y1="0" x2="0" y2="1">
              {opaqueStops.map((color, index) => (
                <Stop
                  key={opaqueOffsets[index]}
                  offset={opaqueOffsets[index]}
                  stopColor={color}
                  stopOpacity={1}
                />
              ))}
            </LinearGradient>
          </Defs>
          <Rect width={rectWidth} height={rectHeight} fill="url(#pd-opaque-gradient)" />
        </Svg>
      </View>
    )
  }

  return (
    <View style={styles.absolute} pointerEvents="none" onLayout={handleContainerLayout}>
      <View style={[styles.absolute, { backgroundColor: washColor }]} />
      {layers.map((item) => (
        <Layer
          key={item.id}
          item={item}
          blur={effectiveBlur}
          washColor={washColor}
          washStops={washStops}
          trueGaussian={trueGaussian}
          instant={!!endColor}
          gaussianStops={gaussianStops}
          gaussianOffsets={gaussianOffsets}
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
    // 原先向上偏移过多，背景封面整体显得偏高；只回收一部分偏移，让封面背景略向下。
    transform: [{ scale: 1.35 }, { translateY: -24 }],
  },
})
