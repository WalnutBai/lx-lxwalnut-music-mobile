import { memo, useCallback, useEffect, useRef, useState } from 'react'
import { Animated, StyleSheet, View } from 'react-native'
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg'
import { useTheme } from '@/store/theme/hook'
import ImageBackground from '@/components/common/ImageBackground'
import { defaultHeaders } from '@/components/common/Image'

/**
 * 播放页「封面渐变」背景（落雪风格）：封面强模糊后整图铺满，
 * 上面压一层顶部到底部、由深到浅的纯色渐变遮罩（顶部保留封面包彩，底部接近纯色）。
 *
 * 切歌防闪烁机制（对应此前"先闪大图再变渐变"的 bug）：
 * - 每首歌一个独立背景层，新层初始 opacity=0，等图片解码+模糊完成（onLoad）后
 *   才 350ms 淡入，期间一直显示上一首的背景；
 * - 所有层之下垫一张不透明纯色底板，首屏（没有上一首）时显示底板而非未处理的封面；
 * - 层淡入完成后才清理旧层，加载失败则保持旧背景，任何时刻都不露原图。
 */

interface LayerItem {
  id: number
  pic: string
}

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

const luminance = ({ r, g, b }: Rgb) => (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255

const toCssRgb = ({ r, g, b }: Rgb) =>
  `rgb(${Math.round(r)}, ${Math.round(g)}, ${Math.round(b)})`

/** 单个背景层：透明加载 → onLoad 后淡入 → 淡入完成回调清理旧层 */
const Layer = memo(
  ({
    item,
    blur,
    washColor,
    washStops,
    onShown,
    onFailed,
  }: {
    item: LayerItem
    blur: number
    washColor: string
    washStops: [number, number, number]
    onShown: (id: number) => void
    onFailed: (id: number) => void
  }) => {
    const opacity = useRef(new Animated.Value(0)).current
    const gradientId = useRef(`pd-gradient-${item.id}`).current

    const handleLoad = useCallback(() => {
      Animated.timing(opacity, {
        toValue: 1,
        duration: 350,
        useNativeDriver: true,
      }).start(({ finished }) => {
        if (finished) onShown(item.id)
      })
    }, [opacity, onShown, item.id])

    const handleError = useCallback(() => onFailed(item.id), [onFailed, item.id])

    return (
      <Animated.View style={[styles.absolute, { opacity }]} pointerEvents="none">
        <ImageBackground
          source={{ uri: item.pic, headers: defaultHeaders }}
          resizeMode="cover"
          blurRadius={blur}
          style={styles.absolute}
          onLoad={handleLoad}
          onError={handleError}
        >
          <Svg width="100%" height="100%">
            <Defs>
              <LinearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
                <Stop offset="0" stopColor={washColor} stopOpacity={washStops[0]} />
                <Stop offset="0.5" stopColor={washColor} stopOpacity={washStops[1]} />
                <Stop offset="1" stopColor={washColor} stopOpacity={washStops[2]} />
              </LinearGradient>
            </Defs>
            <Rect width="100%" height="100%" fill={`url(#${gradientId})`} />
          </Svg>
        </ImageBackground>
      </Animated.View>
    )
  }
)

export default memo(({ pic, blur }: { pic: string; blur: number }) => {
  const theme = useTheme()
  const [layers, setLayers] = useState<LayerItem[]>(() => [{ id: 0, pic }])
  const idRef = useRef(0)

  const handlePicChange = useCallback((next: string) => {
    setLayers((prev) => {
      if (prev.length && prev[prev.length - 1].pic === next) return prev
      return [...prev, { id: ++idRef.current, pic: next }]
    })
  }, [])

  // pic 变化只入队新层，不动旧层 —— 旧背景在新层就绪前始终完整可见
  useEffect(() => {
    handlePicChange(pic)
  }, [pic, handlePicChange])

  const handleShown = useCallback((id: number) => {
    // 新层淡入完成：清掉它下面的所有旧层（保留更晚入队、正在加载的层）
    setLayers((prev) => prev.filter((l) => l.id === id || l.id > id))
  }, [])

  const handleFailed = useCallback((id: number) => {
    // 新层加载失败：移除失败层，旧背景继续显示
    setLayers((prev) => prev.filter((l) => l.id !== id))
  }, [])

  // 浅色主题往白洗（落雪纸感），深色主题往主题底色洗（暗调氛围）
  const base = parseColor(theme['c-content-background'])
  const isLightTheme = luminance(base) > 0.55
  const washColor = isLightTheme ? '#FFFFFF' : toCssRgb(base)
  const washStops: [number, number, number] = isLightTheme
    ? [0.38, 0.68, 0.94]
    : [0.35, 0.62, 0.92]

  // 渐变模式下模糊下限 8：封面包彩要留住但图案必须不可辨（theme.blur 弱时不再露大图）
  const effectiveBlur = Math.max(blur, 8)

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
})
