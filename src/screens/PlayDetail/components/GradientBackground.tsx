import { memo, useCallback, useEffect, useMemo, useRef, useState, type ComponentProps } from 'react'
import { Animated, Easing, Image, StyleSheet, View } from 'react-native'
import Svg, { Defs, LinearGradient, RadialGradient, Rect, Stop } from 'react-native-svg'
import { useTheme } from '@/store/theme/hook'
import ImageBackground from '@/components/common/ImageBackground'
import BlurBackdropView from '@/components/BlurBackdropView'
import { registerGaussianLayer, unregisterGaussianLayer } from '@/utils/webPlayerLog'
import { defaultHeaders } from '@/components/common/Image'
import { useWindowSize } from '@/utils/hooks'
import useCoverPalette from '@/utils/hooks/useCoverPalette'
import { clamp, hslToRgb, luminance, parseColor, rgbToHsl, toCssRgb, toHex } from '@/utils/color'
import {
  collapseTuneIntoEndColor,
  deriveTunePalette,
  EMPTY_PALETTE,
  resolveTuneColor,
  stopBaseColor,
  type BgTuneParams,
} from '@/core/bgTune'
import { NOISE_TEXTURE_URI } from '@/utils/noiseTexture'
import { blurStateProbe } from '@/utils/drawerPerfProbe'
import { useBgTunePreview } from '@/core/bgTuneDebug'

interface LayerItem {
  id: number
  pic: string
}

interface OverlayLayer {
  color: string
  alpha: number
  key: string
}

const EMPTY_OVERLAYS: readonly OverlayLayer[] = []

const makeGradientId = (instanceId: string, source: string) => {
  let hash = 2166136261
  const input = `${instanceId}|${source}`
  for (let index = 0; index < input.length; index++) {
    hash ^= input.charCodeAt(index)
    hash = Math.imul(hash, 16777619)
  }
  const safeInstanceId = instanceId.replace(/[^a-zA-Z0-9_-]/g, '_') || 'background'
  return `pd-gradient-${safeInstanceId}-${(hash >>> 0).toString(36)}`
}

export interface GradientCheckStop {
  pos: number
  color: string
  alpha: number
  resolved?: string | null
}

export const formatGradientStops = (stops: readonly GradientCheckStop[]): string => {
  if (!stops.length) return '[]'
  return stops
    .map((stop, index) => {
      const from = stop.pos
      const to = index + 1 < stops.length ? stops[index + 1].pos : 1
      const color =
        stop.resolved && stop.resolved !== stop.color
          ? `${stop.color}→${stop.resolved}`
          : stop.color
      return `${index + 1}档(${from}~${to}) ${color}@${stop.alpha}`
    })
    .join(' | ')
}

const DEFAULT_IMAGE_SCALE = 1.35
const DEFAULT_IMAGE_OFFSET_Y = -24

const MAX_BACKGROUND_LAYERS = 3

const TRUE_GAUSSIAN_LAYERS = 1

const TRUE_GAUSSIAN_FADE_MS = 350

const GAUSSIAN_MIN_BLUR = 16

const GAUSSIAN_BLUR_GAIN = 4

const GAUSSIAN_MIN_BLUR_STRONG = 28
const GAUSSIAN_BLUR_GAIN_STRONG = 7

const GAUSSIAN_DOWNSAMPLE_FACTOR = 6

const GAUSSIAN_SOFT_OVERLAY_ALPHA = 0.16

const GAUSSIAN_STOPS_LIGHT: readonly (readonly [string, number])[] = [
  ['#B7B0C1', 0.32],
  ['#C9C2D1', 0.5],
  ['#E1DDE6', 0.92],
  ['#F1EFF3', 0.97],
  ['#FAF9FB', 0.99],
]

const GAUSSIAN_STOPS_DARK: readonly (readonly [string, number])[] = [
  ['#45414D', 0.32],
  ['#615A68', 0.5],
  ['#88818E', 0.92],
  ['#B4AEB8', 0.97],
  ['#D5D1D8', 0.99],
]

const GAUSSIAN_STOP_OFFSETS = [0, 0.22, 0.45, 0.7, 1] as const

const GAUSSIAN_STOP_OFFSETS_WITH_END = [0, 0.14, 0.3, 0.5, 0.66, 1] as const

const TINT_LIGHTNESS_FACTOR = 0.82
const TINT_SATURATION_MAX = 0.3
const TINT_SATURATION_MIN = 0.06
const TINT_LIGHTNESS_MIN = 0.06
const TINT_LIGHTNESS_MAX = 0.94

export const buildTintStops = (
  coverHex: string | undefined,
  isLightTheme: boolean,
  base: readonly (readonly [string, number])[]
): readonly (readonly [string, number])[] | null => {
  if (!coverHex) return null
  const palette = deriveTunePalette(coverHex, isLightTheme)
  if (!palette.raw) return null
  const { h, s } = rgbToHsl(palette.raw)
  const tintS = clamp(s, TINT_SATURATION_MIN, TINT_SATURATION_MAX)
  return base.map(([color, opacity]) => {
    const key = color.trim().toLowerCase()
    if (key === 'raw') return [toCssRgb(palette.raw!), opacity] as const
    if (key === 'auto') {
      return [toCssRgb(palette.canvas ?? palette.raw!), opacity] as const
    }
    if (key === 'shield') {
      return [toCssRgb(palette.shield ?? palette.raw!), opacity] as const
    }
    const { l } = rgbToHsl(parseColor(color))
    const tinted = hslToRgb(
      h,
      tintS,
      clamp(l * TINT_LIGHTNESS_FACTOR, TINT_LIGHTNESS_MIN, TINT_LIGHTNESS_MAX)
    )
    return [toHex(tinted), opacity] as const
  })
}

const REF_MAIN_BASE_LIGHT = 0.34
const REF_MAIN_BASE_DARK = 0.24

const REF_CANVAS_STOP_ALPHA = 0.42
const REF_MAIN_HEAD_FACTOR = 0.22

const REF_MAIN_OFFSETS = [0, 0.34, 0.78, 1] as const

interface ReferenceMaskScheme {
  main: readonly (readonly [string, number])[]
}

const buildReferenceMask = (
  coverHex: string | undefined,
  isLightTheme: boolean
): ReferenceMaskScheme | null => {
  const palette = deriveTunePalette(coverHex, isLightTheme)
  if (!palette.canvas || !palette.raw) return null

  const canvasCss = toCssRgb(palette.canvas)
  const rawCss = toCssRgb(palette.raw)

  const mainBase = isLightTheme ? REF_MAIN_BASE_LIGHT : REF_MAIN_BASE_DARK

  return {
    main: [
      [rawCss, mainBase * REF_MAIN_HEAD_FACTOR],
      [rawCss, mainBase],
      [canvasCss, REF_CANVAS_STOP_ALPHA],
      [canvasCss, 1],
    ] as const,
  }
}

const STOPS_CROSSFADE_MS = 360

const sameStops = (
  a: readonly (readonly [string, number])[] | null | undefined,
  b: readonly (readonly [string, number])[] | null | undefined
) => {
  if (a === b) return true
  if (!a || !b || a.length !== b.length) return false
  for (let index = 0; index < a.length; index++) {
    if (a[index][0] !== b[index][0] || a[index][1] !== b[index][1]) return false
  }
  return true
}

const useStopsCrossfade = (stops: readonly (readonly [string, number])[] | null | undefined) => {
  const [previous, setPrevious] = useState<readonly (readonly [string, number])[] | null>(null)
  const lastRef = useRef(stops)
  const fade = useRef(new Animated.Value(1)).current
  const reverse = useMemo(
    () => fade.interpolate({ inputRange: [0, 1], outputRange: [1, 0] }),
    [fade]
  )

  useEffect(() => {
    const last = lastRef.current
    lastRef.current = stops
    if (sameStops(last, stops) || !last || !stops) {
      if (!stops) {
        fade.setValue(1)
        setPrevious((current) => (current ? null : current))
      }
      return
    }
    setPrevious(last)
    fade.setValue(0)
    const animation = Animated.timing(fade, {
      toValue: 1,
      duration: STOPS_CROSSFADE_MS,
      easing: Easing.out(Easing.quad),
      useNativeDriver: true,
    })
    animation.start(({ finished }) => {
      if (finished) setPrevious(null)
    })
    return () => animation.stop()
  }, [stops, fade])

  return { previous, reverse }
}

const Layer = memo(
  ({
    instanceId,
    item,
    blur,
    washColor,
    washStops,
    trueGaussian,
    instant,
    overlays,
    textureAlpha,
    imageScale,
    imageOffsetY,
    downsampleFactor,
    forceRenderScript,
    freezeBlur,
    gaussianStops,
    gaussianOffsets,
    fadeStops,
    fadeProgress,
    rectWidth,
    rectHeight,
    onShown,
    onFailed,
  }: {
    instanceId: string
    item: LayerItem
    blur: number
    washColor: string
    washStops: [number, number, number]
    trueGaussian: boolean
    instant: boolean
    overlays: readonly OverlayLayer[]
    textureAlpha: number
    imageScale: number
    imageOffsetY: number
    downsampleFactor: number
    forceRenderScript: boolean
    freezeBlur: boolean
    gaussianStops: readonly (readonly [string, number])[]
    gaussianOffsets: readonly number[]
    fadeStops?: readonly (readonly [string, number])[] | null
    fadeProgress?: Animated.Value
    rectWidth: number | string
    rectHeight: number | string
    onShown: (id: number) => void
    onFailed: (id: number) => void
  }) => {
    const opacity = useRef(new Animated.Value(instant ? 1 : 0)).current
    const gradientId = useMemo(() => {
      const source = trueGaussian
        ? gaussianStops
            .map(
              ([color, stopOpacity], index) => `${color}|${stopOpacity}|${gaussianOffsets[index]}`
            )
            .join(';')
        : `${washColor}|${washStops.join('|')}`
      return makeGradientId(`${instanceId}-${item.id}`, source)
    }, [gaussianOffsets, gaussianStops, instanceId, item.id, trueGaussian, washColor, washStops])
    const tintCrossfade = useStopsCrossfade(trueGaussian ? (fadeStops ?? null) : null)
    const baseCrossfade = useStopsCrossfade(trueGaussian ? gaussianStops : null)
    const tintLayerOpacity = useMemo(
      () =>
        fadeProgress
          ? fadeProgress.interpolate({
              inputRange: [0, 0.02, 0.04, 1],
              outputRange: [0, 0, 1, 1],
              extrapolate: 'clamp',
            })
          : 1,
      [fadeProgress]
    )
    const baseMaskOpacity = useMemo(
      () =>
        fadeProgress
          ? fadeProgress.interpolate({
              inputRange: [0, 1],
              outputRange: [1, 0],
              extrapolate: 'clamp',
            })
          : null,
      [fadeProgress]
    )
    const renderStopsLayer = (
      suffix: string,
      stops: readonly (readonly [string, number])[],
      layerOpacity: Animated.WithAnimatedValue<number>
    ) => {
      const id = makeGradientId(
        `${instanceId}-${item.id}-${suffix}`,
        stops
          .map(([color, stopOpacity], index) => `${color}|${stopOpacity}|${gaussianOffsets[index]}`)
          .join(';')
      )
      return (
        <Animated.View
          key={id}
          style={[styles.absolute, { opacity: layerOpacity }]}
          pointerEvents="none"
        >
          <Svg
            key={id}
            width={rectWidth}
            height={rectHeight}
            preserveAspectRatio="none"
            style={styles.absolute}
          >
            <Defs>
              <LinearGradient key={id} id={id} x1="0" y1="0" x2="0" y2="1">
                {stops.map(([color, stopOpacity], index) => (
                  <Stop
                    key={gaussianOffsets[index]}
                    offset={gaussianOffsets[index]}
                    stopColor={color}
                    stopOpacity={stopOpacity}
                  />
                ))}
              </LinearGradient>
            </Defs>
            <Rect key={id} width={rectWidth} height={rectHeight} fill={`url(#${id})`} />
          </Svg>
        </Animated.View>
      )
    }

    const imageStyle = useMemo(
      () => ({ transform: [{ scale: imageScale }, { translateY: imageOffsetY }] }),
      [imageScale, imageOffsetY]
    )

    const handleLoad = useCallback(() => {
      if (instant) {
        onShown(item.id)
        return
      }
      Animated.timing(opacity, {
        toValue: 1,
        duration: 350,
        useNativeDriver: true,
      }).start(({ finished }) => {
        if (finished) {
          onShown(item.id)
        }
      })
    }, [blur, instant, item.id, onShown, opacity, trueGaussian])

    const handleError = useCallback(() => {
      onFailed(item.id)
    }, [item.id, onFailed])

    const handleLayerLayout = useCallback(() => {}, [])

    return (
      <Animated.View
        style={[styles.absolute, { opacity }]}
        pointerEvents="none"
        onLayout={handleLayerLayout}
      >
        <BlurBackdropView
          blurRadius={blur}
          trueGaussian={trueGaussian}
          downsampleFactor={trueGaussian ? downsampleFactor : 1}
          forceRenderScript={forceRenderScript}
          freezeBlur={freezeBlur}
          collapsable={false}
          style={textureAlpha >= 1 ? styles.absolute : [styles.absolute, { opacity: textureAlpha }]}
          onBlurStateChange={__DEV__ ? blurStateProbe : undefined}
        >
          <ImageBackground
            source={{ uri: item.pic, headers: defaultHeaders }}
            resizeMode="cover"
            blurRadius={trueGaussian ? 0 : blur}
            fadeDuration={trueGaussian ? TRUE_GAUSSIAN_FADE_MS : undefined}
            imageStyle={trueGaussian ? imageStyle : undefined}
            style={styles.absolute}
            onLoad={handleLoad}
            onError={handleError}
          />
        </BlurBackdropView>
        {overlays.map((overlay) => (
          <View
            key={overlay.key}
            pointerEvents="none"
            style={[styles.absolute, { backgroundColor: overlay.color, opacity: overlay.alpha }]}
          />
        ))}
        {trueGaussian ? (
          <>
            {fadeStops ? (
              <Animated.View
                style={[styles.absolute, { opacity: tintLayerOpacity }]}
                pointerEvents="none"
              >
                {renderStopsLayer('mask-tint-next', fadeStops, 1)}
                {tintCrossfade.previous
                  ? renderStopsLayer(
                      'mask-tint-prev',
                      tintCrossfade.previous,
                      tintCrossfade.reverse
                    )
                  : null}
              </Animated.View>
            ) : null}
            <Animated.View
              style={[styles.absolute, baseMaskOpacity ? { opacity: baseMaskOpacity } : null]}
              pointerEvents="none"
            >
              {renderStopsLayer('mask-base-next', gaussianStops, 1)}
              {baseCrossfade.previous
                ? renderStopsLayer('mask-base-prev', baseCrossfade.previous, baseCrossfade.reverse)
                : null}
            </Animated.View>
          </>
        ) : (
          <Animated.View
            style={[styles.absolute, baseMaskOpacity ? { opacity: baseMaskOpacity } : null]}
            pointerEvents="none"
          >
            <Svg
              key={gradientId}
              width={rectWidth}
              height={rectHeight}
              preserveAspectRatio="none"
              style={styles.absolute}
            >
              <Defs>
                <RadialGradient
                  key={gradientId}
                  id={gradientId}
                  cx="50%"
                  cy="38%"
                  r="82%"
                  fx="50%"
                  fy="38%"
                >
                  <Stop offset="0" stopColor={washColor} stopOpacity={washStops[0]} />
                  <Stop offset="0.58" stopColor={washColor} stopOpacity={washStops[1]} />
                  <Stop offset="1" stopColor={washColor} stopOpacity={washStops[2]} />
                </RadialGradient>
              </Defs>
              <Rect
                key={gradientId}
                width={rectWidth}
                height={rectHeight}
                fill={`url(#${gradientId})`}
              />
            </Svg>
          </Animated.View>
        )}
      </Animated.View>
    )
  }
)

const GradientBackgroundInner = memo(
  ({
    instanceId = 'gradient-background',
    pic,
    blur,
    trueGaussian = false,
    height,
    endColor,
    opaque = false,
    maskStyle = 'original',
    maskStyleFadeProgress,
    palettePic,
    tune,
    forceRenderScript = false,
    freezeBlur = false,
    downsampleFactor,
  }: {
    instanceId?: string
    pic: string
    blur: number
    trueGaussian?: boolean
    opaque?: boolean
    height?: number
    endColor?: string
    maskStyle?: LX.AppSetting['playDetail.bgMaskStyle']
    palettePic?: string
    maskStyleFadeProgress?: Animated.Value
    tune?: BgTuneParams
    forceRenderScript?: boolean
    freezeBlur?: boolean
    downsampleFactor?: number
  }) => {
    const theme = useTheme()
    const { width: winWidth, height: winHeight } = useWindowSize()
    const [layers, setLayers] = useState<LayerItem[]>(() => [{ id: 0, pic }])
    const idRef = useRef(0)
    const [currentPic, setCurrentPic] = useState(pic)
    useEffect(() => {
      setCurrentPic((previous) => (previous === pic ? previous : pic))
    }, [pic])
    useEffect(() => {
      if (!trueGaussian || opaque) return
      registerGaussianLayer(instanceId, blur)
      return () => {
        unregisterGaussianLayer(instanceId)
      }
    }, [instanceId, trueGaussian, blur, opaque])
    const [containerSize, setContainerSize] = useState({ width: 0, height: 0 })
    const handleContainerLayout = useCallback(
      (event: { nativeEvent: { layout: { width: number; height: number } } }) => {
        const { width, height: layoutHeight } = event.nativeEvent.layout
        setContainerSize((prev) =>
          prev.width === width && prev.height === layoutHeight
            ? prev
            : { width, height: layoutHeight }
        )
      },
      []
    )

    const handlePicChange = useCallback((next: string) => {
      setLayers((previous) => {
        if (previous.length && previous[previous.length - 1].pic === next) return previous
        const nextLayers = [...previous, { id: ++idRef.current, pic: next }]
        const retainedLayers =
          nextLayers.length <= MAX_BACKGROUND_LAYERS
            ? nextLayers
            : [nextLayers[0], ...nextLayers.slice(-(MAX_BACKGROUND_LAYERS - 1))]
        return retainedLayers
      })
    }, [])

    useEffect(() => {
      if (trueGaussian) return
      handlePicChange(pic)
    }, [handlePicChange, pic, trueGaussian])

    const handleShown = useCallback((id: number) => {
      setLayers((previous) => previous.filter((layer) => layer.id === id || layer.id > id))
    }, [])

    const handleFailed = useCallback((id: number) => {
      setLayers((previous) => previous.filter((layer) => layer.id !== id))
    }, [])

    const renderedLayers = useMemo<LayerItem[]>(
      () => (trueGaussian ? [{ id: 0, pic: currentPic }] : layers),
      [trueGaussian, currentPic, layers]
    )

    const tintMaskEnabled =
      (maskStyle === 'tint' || maskStyle === 'tintBlur') && trueGaussian && !endColor
    const referenceMaskEnabled =
      (maskStyle === 'reference' || maskStyle === 'referenceBlur') && trueGaussian && !endColor
    const strongBlurEnabled =
      maskStyle === 'blur' || maskStyle === 'tintBlur' || maskStyle === 'referenceBlur'
    const lyricMaskFadeEnabled = maskStyleFadeProgress != null && tintMaskEnabled
    const tuneEnabled = !!tune && trueGaussian && !opaque
    const coverColor = useCoverPalette(
      tintMaskEnabled || referenceMaskEnabled || tuneEnabled ? palettePic || pic : undefined
    )

    const base = parseColor(theme['c-content-background'])
    const isLightTheme = luminance(base) > 0.55

    const tunePalette = useMemo(
      () => (tuneEnabled ? deriveTunePalette(coverColor, isLightTheme) : EMPTY_PALETTE),
      [tuneEnabled, coverColor, isLightTheme]
    )
    const tuneTintStops = useMemo(() => {
      if (!tuneEnabled || !tintMaskEnabled || !tune) return null
      return buildTintStops(
        coverColor,
        isLightTheme,
        tune.gradient.map((stop) => [stopBaseColor(stop), stop.alpha] as const)
      )
    }, [tuneEnabled, tintMaskEnabled, tune, coverColor, isLightTheme])
    const tuneMainBase = useMemo(
      () =>
        tuneEnabled && tune
          ? tune.gradient.map(
              (stop) =>
                [
                  resolveTuneColor(stopBaseColor(stop), tunePalette, 'transparent'),
                  stop.alpha,
                ] as const
            )
          : null,
      [tuneEnabled, tune, tunePalette]
    )
    const tuneResolved = useMemo(() => {
      if (!tuneEnabled || !tune || !tuneMainBase) return null
      return {
        base: resolveTuneColor(tune.baseColor, tunePalette, toCssRgb(base)),
        tint: resolveTuneColor(tune.tintColor, tunePalette, 'transparent'),
        ambient: resolveTuneColor(tune.ambientColor, tunePalette, 'transparent'),
        main: lyricMaskFadeEnabled ? tuneMainBase : (tuneTintStops ?? tuneMainBase),
        mainOffsets: tune.gradient.map((stop) => stop.pos),
      }
    }, [tuneEnabled, tune, tunePalette, tuneMainBase, tuneTintStops, lyricMaskFadeEnabled, base])
    useEffect(() => {
      if (!tintMaskEnabled && !tuneEnabled) return
      console.log('[BG-TINT]', {
        instanceId,
        maskStyle,
        tintMaskEnabled,
        tuneEnabled,
        hasPic: !!pic,
        picScheme: pic ? `${pic.slice(0, pic.indexOf(':') + 1)}` : null,
        picHost: pic
          ? pic
              .replace(/^[a-z][a-z0-9+.-]*:\/\//i, '')
              .split('/')[0]
              .replace(/^.*@/, '')
              .split('?')[0]
          : null,
        tintAlpha: tune?.tintAlpha,
        coverColor: coverColor ?? null,
        tint: tuneResolved?.tint ?? null,
      })
    }, [instanceId, maskStyle, tintMaskEnabled, tuneEnabled, pic, tune, coverColor, tuneResolved])
    const tuneEndCollapse = useMemo(
      () =>
        tuneResolved
          ? collapseTuneIntoEndColor(tuneResolved.main, tuneResolved.mainOffsets, endColor)
          : null,
      [tuneResolved, endColor]
    )
    const washColor = endColor ? endColor : isLightTheme ? '#FFFFFF' : toCssRgb(base)
    const washStops: [number, number, number] = isLightTheme
      ? [0.38, 0.16, 0.02]
      : [0.24, 0.1, 0.02]
    const tintStops = useMemo(
      () =>
        tintMaskEnabled
          ? buildTintStops(
              coverColor,
              isLightTheme,
              isLightTheme ? GAUSSIAN_STOPS_LIGHT : GAUSSIAN_STOPS_DARK
            )
          : null,
      [tintMaskEnabled, coverColor, isLightTheme]
    )
    const referenceMask = useMemo(
      () => (referenceMaskEnabled ? buildReferenceMask(coverColor, isLightTheme) : null),
      [referenceMaskEnabled, coverColor, isLightTheme]
    )
    const lyricFadeStops = useMemo(() => {
      if (!lyricMaskFadeEnabled) return null
      if (tuneEnabled && tune) return tuneTintStops
      return buildTintStops(
        coverColor,
        isLightTheme,
        isLightTheme ? GAUSSIAN_STOPS_LIGHT : GAUSSIAN_STOPS_DARK
      )
    }, [lyricMaskFadeEnabled, tuneEnabled, tune, tuneTintStops, coverColor, isLightTheme])
    const gaussianStops: readonly (readonly [string, number])[] = useMemo(() => {
      if (tuneEndCollapse) return tuneEndCollapse.stops
      if (tuneResolved) return tuneResolved.main
      if (referenceMask) return referenceMask.main
      const themeStops =
        tintStops && !lyricMaskFadeEnabled
          ? tintStops
          : isLightTheme
            ? GAUSSIAN_STOPS_LIGHT
            : GAUSSIAN_STOPS_DARK
      if (!endColor) return themeStops
      return [
        themeStops[0],
        themeStops[1],
        [themeStops[2][0], 0.9],
        [endColor, 0.96],
        [endColor, 1.0],
        [endColor, 1.0],
      ] as const
    }, [
      isLightTheme,
      endColor,
      tintStops,
      referenceMask,
      tuneResolved,
      tuneEndCollapse,
      lyricMaskFadeEnabled,
    ])
    const gaussianOffsets = useMemo(() => {
      if (tuneEndCollapse) return tuneEndCollapse.offsets
      if (tuneResolved) return tuneResolved.mainOffsets
      if (referenceMask) return REF_MAIN_OFFSETS
      return endColor ? GAUSSIAN_STOP_OFFSETS_WITH_END : GAUSSIAN_STOP_OFFSETS
    }, [endColor, referenceMask, tuneResolved, tuneEndCollapse])

    const rectWidth: number | string =
      containerSize.width > 0 ? containerSize.width : winWidth > 0 ? winWidth : '100%'
    const rectHeight: number | string =
      height && height > 0
        ? height
        : containerSize.height > 0
          ? containerSize.height
          : winHeight > 0
            ? winHeight
            : '100%'

    const tuneMainHasDynamicToken = !!tune?.gradient?.some((stop) => {
      const key = stopBaseColor(stop).trim().toLowerCase()
      return key === 'raw' || key === 'auto' || key === 'shield'
    })
    const softOverlayColorTune =
      tuneEnabled && tune && tune.softOverlayAlpha > 0
        ? resolveTuneColor(tune.softOverlayColor, tunePalette, toCssRgb(base))
        : null
    const softOverlayColor = !tuneEnabled && trueGaussian ? toCssRgb(base) : softOverlayColorTune
    const overlays = useMemo<readonly OverlayLayer[]>(() => {
      if (tuneEnabled && tune && tuneResolved) {
        const arr: OverlayLayer[] = []
        if (tune.tintAlpha > 0 && tintMaskEnabled) {
          arr.push({ key: 'tint', color: tuneResolved.tint, alpha: tune.tintAlpha })
        }
        if (tune.ambientAlpha > 0)
          arr.push({ key: 'ambient', color: tuneResolved.ambient, alpha: tune.ambientAlpha })
        if (softOverlayColorTune)
          arr.push({ key: 'soft', color: softOverlayColorTune, alpha: tune.softOverlayAlpha })
        return arr
      }
      return softOverlayColor == null
        ? EMPTY_OVERLAYS
        : [{ key: 'soft', color: softOverlayColor, alpha: GAUSSIAN_SOFT_OVERLAY_ALPHA }]
    }, [tuneEnabled, tune, tuneResolved, softOverlayColor, tintMaskEnabled])
    const effectiveBlur =
      tuneEnabled && tune
        ? tune.blur
        : trueGaussian
          ? Math.max(
              blur * (strongBlurEnabled ? GAUSSIAN_BLUR_GAIN_STRONG : GAUSSIAN_BLUR_GAIN),
              strongBlurEnabled ? GAUSSIAN_MIN_BLUR_STRONG : GAUSSIAN_MIN_BLUR
            )
          : Math.max(blur, 0)
    const effectiveDownsample =
      tuneEnabled && tune ? tune.downsample : (downsampleFactor ?? GAUSSIAN_DOWNSAMPLE_FACTOR)
    const effectiveImageScale = tuneEnabled && tune ? tune.imageScale : DEFAULT_IMAGE_SCALE
    const effectiveImageOffsetY = tuneEnabled && tune ? tune.imageOffsetY : DEFAULT_IMAGE_OFFSET_Y
    const baseLayerColor =
      tuneEnabled && tune && tuneResolved ? (endColor ? endColor : tuneResolved.base) : washColor
    const baseLayerAlpha = tuneEnabled && tune ? tune.baseAlpha : 1
    const noiseAlpha = tuneEnabled && tune ? tune.noiseAlpha : 0

    if (opaque) {
      const opaqueEnd = toCssRgb(parseColor(endColor || theme['c-main-background']))
      const baseStops = isLightTheme ? GAUSSIAN_STOPS_LIGHT : GAUSSIAN_STOPS_DARK
      const opaqueStops: string[] = [...baseStops.map(([color]) => color), opaqueEnd]
      const opaqueOffsets = [0, 0.18, 0.38, 0.58, 0.78, 1]
      return (
        <View style={styles.absolute} pointerEvents="none" onLayout={handleContainerLayout}>
          <Svg
            width={rectWidth}
            height={rectHeight}
            preserveAspectRatio="none"
            style={styles.absolute}
          >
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
        <View
          style={[
            styles.absolute,
            baseLayerAlpha >= 1
              ? { backgroundColor: baseLayerColor }
              : { backgroundColor: baseLayerColor, opacity: baseLayerAlpha },
          ]}
        />
        {renderedLayers.map((item) => (
          <Layer
            key={`${instanceId}-${item.id}`}
            instanceId={instanceId}
            item={item}
            blur={effectiveBlur}
            washColor={washColor}
            washStops={washStops}
            trueGaussian={trueGaussian}
            instant={trueGaussian || !!endColor}
            overlays={overlays}
            textureAlpha={tuneEnabled && tune ? tune.textureAlpha : 1}
            imageScale={effectiveImageScale}
            imageOffsetY={effectiveImageOffsetY}
            downsampleFactor={effectiveDownsample}
            forceRenderScript={forceRenderScript}
            freezeBlur={freezeBlur}
            gaussianStops={gaussianStops}
            gaussianOffsets={gaussianOffsets}
            fadeStops={lyricFadeStops}
            fadeProgress={lyricMaskFadeEnabled ? maskStyleFadeProgress : undefined}
            rectWidth={rectWidth}
            rectHeight={rectHeight}
            onShown={handleShown}
            onFailed={handleFailed}
          />
        ))}
        {noiseAlpha > 0 ? (
          <Image
            source={{ uri: NOISE_TEXTURE_URI }}
            resizeMode="repeat"
            style={[styles.absolute, { opacity: noiseAlpha }]}
          />
        ) : null}
      </View>
    )
  }
)

export default memo((props: ComponentProps<typeof GradientBackgroundInner>) => {
  const preview = useBgTunePreview()
  return <GradientBackgroundInner {...props} tune={preview ?? props.tune} />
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
