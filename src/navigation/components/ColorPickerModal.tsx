import { memo, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import {
  PanResponder,
  StyleSheet,
  TextInput,
  TouchableOpacity,
  TouchableWithoutFeedback,
  View,
  type LayoutChangeEvent,
} from 'react-native'
import { Navigation } from 'react-native-navigation'
import LinearGradient from 'react-native-linear-gradient'
import Svg, { Defs, Pattern, Rect } from 'react-native-svg'
import Animated, {
  Easing as RNEasing,
  ReduceMotion,
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated'

import { useI18n } from '@/lang'
import { createStyle } from '@/utils/tools'
import { scaleSizeH, scaleSizeW } from '@/utils/pixelRatio'
import Text from '@/components/common/Text'
import { useTheme } from '@/store/theme/hook'
import { useBackHandler } from '@/utils/hooks/useBackHandler'
import { useKeyboard } from '@/utils/hooks'

interface ColorPickerModalProps {
  componentId: string
  initialColor: string
  defaultColor?: string
  title: string
  onConfirm?: (color: string) => void
  onCancel?: () => void
}

interface Hsl {
  /** 0–360 */
  h: number
  /** 0–100 */
  s: number
  /** 0–100 */
  l: number
  /** 0–1 */
  a: number
}

const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v))
const hex2 = (n: number) => clamp(Math.round(n), 0, 255).toString(16).padStart(2, '0')

const hslToRgb = (h: number, s: number, l: number): [number, number, number] => {
  const sat = s / 100
  const lig = l / 100
  const c = (1 - Math.abs(2 * lig - 1)) * sat
  const hp = (((h % 360) + 360) % 360) / 60
  const x = c * (1 - Math.abs((hp % 2) - 1))
  let r = 0
  let g = 0
  let b = 0
  if (hp < 1) {
    r = c
    g = x
  } else if (hp < 2) {
    r = x
    g = c
  } else if (hp < 3) {
    g = c
    b = x
  } else if (hp < 4) {
    g = x
    b = c
  } else if (hp < 5) {
    r = x
    b = c
  } else {
    r = c
    b = x
  }
  const m = lig - c / 2
  return [Math.round((r + m) * 255), Math.round((g + m) * 255), Math.round((b + m) * 255)]
}

const hslToRgbCss = ({ h, s, l }: Hsl) => {
  const [r, g, b] = hslToRgb(h, s, l)
  return `rgb(${r}, ${g}, ${b})`
}

const hslToRgbaCss = ({ h, s, l, a }: Hsl) => {
  const [r, g, b] = hslToRgb(h, s, l)
  return `rgba(${r}, ${g}, ${b}, ${a})`
}

const hslToHexa = ({ h, s, l, a }: Hsl) => {
  const [r, g, b] = hslToRgb(h, s, l)
  return `#${hex2(r)}${hex2(g)}${hex2(b)}${hex2(a * 255)}`.toUpperCase()
}

const rgbToHsl = (r: number, g: number, b: number, a: number): Hsl => {
  const rn = r / 255
  const gn = g / 255
  const bn = b / 255
  const max = Math.max(rn, gn, bn)
  const min = Math.min(rn, gn, bn)
  const d = max - min
  const l = (max + min) / 2
  let h = 0
  let s = 0
  if (d !== 0) {
    s = d / (1 - Math.abs(2 * l - 1))
    if (max === rn) h = ((gn - bn) / d) % 6
    else if (max === gn) h = (bn - rn) / d + 2
    else h = (rn - gn) / d + 4
    h *= 60
    if (h < 0) h += 360
  }
  return { h, s: s * 100, l: l * 100, a }
}

const parseColor = (input: string): Hsl | null => {
  const text = (input || '').trim()
  if (!text) return null
  const hexMatch = /^#([0-9a-f]{3,8})$/i.exec(text)
  if (hexMatch) {
    let hex = hexMatch[1]
    if (hex.length === 3) hex = hex.replace(/./g, (c) => c + c)
    if (hex.length !== 6 && hex.length !== 8) return null
    const r = parseInt(hex.slice(0, 2), 16)
    const g = parseInt(hex.slice(2, 4), 16)
    const b = parseInt(hex.slice(4, 6), 16)
    const a = hex.length === 8 ? parseInt(hex.slice(6, 8), 16) / 255 : 1
    return rgbToHsl(r, g, b, a)
  }
  const rgbMatch =
    /^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)\s*(?:,\s*([\d.]+)\s*)?\)$/i.exec(text)
  if (rgbMatch) {
    return rgbToHsl(
      +rgbMatch[1],
      +rgbMatch[2],
      +rgbMatch[3],
      rgbMatch[4] == null ? 1 : clamp(+rgbMatch[4], 0, 1)
    )
  }
  return null
}

const Checkerboard = memo(
  ({ width, height, cell = 5 }: { width: number; height: number; cell?: number }) => {
    const uid = useRef(`checker-${Math.random().toString(36).slice(2, 8)}`).current
    const size = cell * 2
    return (
      <Svg width={width} height={height} style={StyleSheet.absoluteFill} pointerEvents="none">
        <Defs>
          <Pattern id={uid} x={0} y={0} width={size} height={size} patternUnits="userSpaceOnUse">
            <Rect x={0} y={0} width={size} height={size} fill="#ffffff" />
            <Rect x={0} y={0} width={cell} height={cell} fill="#c8c8c8" />
            <Rect x={cell} y={cell} width={cell} height={cell} fill="#c8c8c8" />
          </Pattern>
        </Defs>
        <Rect x={0} y={0} width={width} height={height} fill={`url(#${uid})`} />
      </Svg>
    )
  }
)

const useDragHandlers = (width: number, height: number, onMove: (x: number, y: number) => void) => {
  const startRef = useRef({ x: 0, y: 0, pageX: 0, pageY: 0, active: false })
  const moveRef = useRef(onMove)
  moveRef.current = onMove

  return useMemo(() => {
    const clampTo = (x: number, y: number) => {
      if (!Number.isFinite(x) || !Number.isFinite(y)) return
      moveRef.current(clamp(x, 0, width), clamp(y, 0, height))
    }
    return PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: (evt) => {
        const { locationX, locationY, pageX, pageY } = evt.nativeEvent
        startRef.current = { x: locationX, y: locationY, pageX, pageY, active: true }
        clampTo(locationX, locationY)
      },
      onPanResponderMove: (_evt, gestureState) => {
        const start = startRef.current
        if (!start.active) return
        clampTo(
          start.x + (gestureState.moveX - start.pageX),
          start.y + (gestureState.moveY - start.pageY)
        )
      },
      onPanResponderRelease: () => {
        startRef.current.active = false
      },
      onPanResponderTerminate: () => {
        startRef.current.active = false
      },
    }).panHandlers
  }, [width, height])
}

const DragArea = memo(
  ({
    style,
    onMove,
    children,
  }: {
    style?: object
    onMove: (x: number, y: number) => void
    children: ReactNode
  }) => {
    const [size, setSize] = useState({ width: 0, height: 0 })
    const handleLayout = useCallback((e: LayoutChangeEvent) => {
      const { width, height } = e.nativeEvent.layout
      setSize((prev) => (prev.width === width && prev.height === height ? prev : { width, height }))
    }, [])
    const handlers = useDragHandlers(size.width, size.height, onMove)
    return (
      <View style={style} onLayout={handleLayout} {...handlers}>
        {children}
      </View>
    )
  }
)

const ColorPickerModal = memo(
  ({ componentId, initialColor, title, onConfirm, onCancel }: ColorPickerModalProps) => {
    const t = useI18n()
    const theme = useTheme()
    const [hsl, setHsl] = useState<Hsl>(
      () => parseColor(initialColor) ?? { h: 0, s: 0, l: 100, a: 1 }
    )
    const [hexText, setHexText] = useState(() =>
      hslToHexa(parseColor(initialColor) ?? { h: 0, s: 0, l: 100, a: 1 })
    )
    const [bodyWidth, setBodyWidth] = useState(0)

    const snap = useSharedValue(0)
    const [sheetHeight, setSheetHeight] = useState(0)
    const closingRef = useRef(false)

    const overlayRef = useRef<View>(null)
    const sheetRef = useRef<View>(null)
    const baseHeightRef = useRef(0)
    const { keyboardShown, keyboardHeight } = useKeyboard()
    const [keyboardShift, setKeyboardShift] = useState(0)

    const handlePanelLayout = useCallback((e: LayoutChangeEvent) => {
      const h = e.nativeEvent.layout.height
      setSheetHeight((prev) => (prev === h ? prev : h))
    }, [])

    const timingConfig = useMemo(
      () => ({
        duration: 250,
        easing: RNEasing.out(RNEasing.exp),
        reduceMotion: ReduceMotion.Never,
      }),
      []
    )

    useEffect(() => {
      if (sheetHeight <= 0 || closingRef.current) return
      snap.value = withTiming(1, timingConfig)
    }, [sheetHeight, snap, timingConfig])

    useEffect(() => {
      if (keyboardShown) return
      setKeyboardShift(0)
      const timer = setTimeout(() => {
        overlayRef.current?.measureInWindow((_x, _y, _w, h) => {
          baseHeightRef.current = h
        })
      }, 300)
      return () => clearTimeout(timer)
    }, [keyboardShown, sheetHeight])

    useEffect(() => {
      if (!keyboardShown || keyboardHeight <= 0) return
      const timer = setTimeout(() => {
        overlayRef.current?.measureInWindow((_x, oy, _w, oh) => {
          sheetRef.current?.measureInWindow((_x2, sy, _w2, sh) => {
            const resized = baseHeightRef.current > 0 && oh < baseHeightRef.current - 40
            if (resized) {
              setKeyboardShift(0)
              return
            }
            const overlap = Math.round(sy + sh - (oy + oh - keyboardHeight))
            setKeyboardShift(overlap > 0 ? overlap : 0)
          })
        })
      }, 80)
      return () => clearTimeout(timer)
    }, [keyboardShown, keyboardHeight])

    const handleClose = useCallback(() => {
      void Navigation.dismissOverlay(componentId)
    }, [componentId])

    const slideOut = useCallback(
      (after: () => void) => {
        if (closingRef.current) return
        closingRef.current = true
        snap.value = withTiming(0, timingConfig, (finished) => {
          'worklet'
          if (finished) runOnJS(after)()
        })
      },
      [snap, timingConfig]
    )

    const handleCancel = useCallback(() => {
      onCancel?.()
      slideOut(handleClose)
    }, [onCancel, slideOut, handleClose])

    const handleConfirm = useCallback(() => {
      const typed = parseColor(hexText)
      onConfirm?.(hslToHexa(typed ?? hsl))
      slideOut(handleClose)
    }, [hexText, hsl, onConfirm, slideOut, handleClose])

    useBackHandler(() => {
      handleCancel()
      return true
    }, 'ColorPickerModal')

    const panelAnimatedStyle = useAnimatedStyle(
      () => ({
        opacity: sheetHeight > 0 ? 1 : 0,
        transform: [{ translateY: (1 - snap.value) * sheetHeight }],
      }),
      [sheetHeight]
    )
    const maskAnimatedStyle = useAnimatedStyle(() => ({ opacity: snap.value * 0.5 }))

    const hexOfHsl = useMemo(() => hslToHexa(hsl), [hsl])
    useEffect(() => {
      setHexText(hexOfHsl)
    }, [hexOfHsl])

    const handleHexSubmit = useCallback(() => {
      const parsed = parseColor(hexText)
      if (parsed) setHsl(parsed)
      else setHexText(hslToHexa(hsl))
    }, [hexText, hsl])

    const hueColor = useMemo(() => hslToRgbCss({ h: hsl.h, s: 100, l: 50, a: 1 }), [hsl.h])
    const currentColor = useMemo(() => hslToRgbCss(hsl), [hsl])
    const currentColorWithAlpha = useMemo(() => hslToRgbaCss(hsl), [hsl])
    const currentColorAlpha0 = useMemo(() => hslToRgbaCss({ ...hsl, a: 0 }), [hsl])

    const BAR = scaleSizeW(24)
    const GAP_HUE = scaleSizeW(45)
    const GAP_ALPHA = scaleSizeW(24)
    const PAD = scaleSizeW(24)
    const squareSize = Math.max(120, bodyWidth - PAD * 2 - BAR - GAP_HUE - BAR - GAP_ALPHA)

    const handleSquareMove = useCallback(
      (x: number, y: number) => {
        setHsl((prev) => ({
          ...prev,
          s: (x / Math.max(1, squareSize)) * 100,
          l: (1 - y / Math.max(1, squareSize)) * 100,
        }))
      },
      [squareSize]
    )

    const handleHueMove = useCallback(
      (_x: number, y: number) => {
        setHsl((prev) => ({ ...prev, h: (y / Math.max(1, squareSize)) * 360 }))
      },
      [squareSize]
    )

    const handleAlphaMove = useCallback(
      (_x: number, y: number) => {
        setHsl((prev) => ({ ...prev, a: 1 - y / Math.max(1, squareSize) }))
      },
      [squareSize]
    )

    const thumbSize = scaleSizeW(12)
    const barThumbHeight = scaleSizeW(4)
    const barThumbWidth = BAR + scaleSizeW(4)

    return (
      <View
        ref={overlayRef}
        style={[styles.overlay, { paddingBottom: keyboardShift }]}
        onLayout={(e) => {
          if (!keyboardShown) baseHeightRef.current = e.nativeEvent.layout.height
        }}
      >
        <TouchableWithoutFeedback
          onPress={handleCancel}
          accessibilityRole="button"
          accessibilityLabel="关闭面板"
        >
          <Animated.View style={[StyleSheet.absoluteFill, styles.mask, maskAnimatedStyle]} />
        </TouchableWithoutFeedback>
        <Animated.View
          ref={sheetRef}
          onLayout={handlePanelLayout}
          style={[
            styles.sheet,
            { backgroundColor: theme['c-popup-background'] },
            panelAnimatedStyle,
          ]}
        >
          <View style={styles.header}>
            <TouchableOpacity onPress={handleCancel} activeOpacity={0.6} style={styles.headerBtn}>
              <Text size={15} color={theme['c-font']}>
                {t('btn_cancel')}
              </Text>
            </TouchableOpacity>
            <Text size={15} color={theme['c-font']} style={styles.headerTitle} numberOfLines={1}>
              {title}
            </Text>
            <TouchableOpacity onPress={handleConfirm} activeOpacity={0.6} style={styles.headerBtn}>
              <Text size={15} color={theme['c-primary-font']}>
                {t('btn_confirm')}
              </Text>
            </TouchableOpacity>
          </View>

          <View
            style={[styles.body, bodyWidth > 0 ? null : styles.bodyHidden]}
            onLayout={(e) => {
              const w = e.nativeEvent.layout.width
              setBodyWidth((prev) => (prev === w ? prev : w))
            }}
          >
            <View style={styles.pickerRow}>
              <DragArea
                style={[styles.square, { width: squareSize, height: squareSize }]}
                onMove={handleSquareMove}
              >
                <View style={[styles.fill, { backgroundColor: hueColor }]}>
                  <LinearGradient
                    pointerEvents="none"
                    start={{ x: 0, y: 0 }}
                    end={{ x: 1, y: 0 }}
                    colors={['#808080', 'rgba(0,0,0,0)']}
                    style={StyleSheet.absoluteFill}
                  />
                  <LinearGradient
                    pointerEvents="none"
                    start={{ x: 0, y: 0 }}
                    end={{ x: 0, y: 1 }}
                    colors={['#ffffff', 'rgba(0,0,0,0)', '#000000']}
                    style={StyleSheet.absoluteFill}
                  />
                </View>
                <View
                  pointerEvents="none"
                  style={[
                    styles.squareThumb,
                    {
                      width: thumbSize,
                      height: thumbSize,
                      borderRadius: thumbSize / 2,
                      left: (hsl.s / 100) * squareSize - thumbSize / 2,
                      top: (1 - hsl.l / 100) * squareSize - thumbSize / 2,
                      backgroundColor: currentColor,
                    },
                  ]}
                />
              </DragArea>

              <DragArea
                style={[styles.bar, { width: BAR, height: squareSize, marginLeft: GAP_HUE }]}
                onMove={handleHueMove}
              >
                <View style={styles.fill}>
                  <LinearGradient
                    pointerEvents="none"
                    start={{ x: 0, y: 0 }}
                    end={{ x: 0, y: 1 }}
                    colors={[
                      '#ff0000',
                      '#ffff00',
                      '#00ff00',
                      '#00ffff',
                      '#0000ff',
                      '#ff00ff',
                      '#ff0000',
                    ]}
                    style={StyleSheet.absoluteFill}
                  />
                </View>
                <View
                  pointerEvents="none"
                  style={[
                    styles.barThumb,
                    {
                      width: barThumbWidth,
                      height: barThumbHeight,
                      top: (hsl.h / 360) * squareSize - barThumbHeight / 2,
                    },
                  ]}
                />
              </DragArea>

              <DragArea
                style={[styles.bar, { width: BAR, height: squareSize, marginLeft: GAP_ALPHA }]}
                onMove={handleAlphaMove}
              >
                <View style={styles.fill}>
                  <Checkerboard width={BAR} height={squareSize} cell={4} />
                  <LinearGradient
                    pointerEvents="none"
                    start={{ x: 0, y: 0 }}
                    end={{ x: 0, y: 1 }}
                    colors={[currentColorWithAlpha, currentColorAlpha0]}
                    style={StyleSheet.absoluteFill}
                  />
                </View>
                <View
                  pointerEvents="none"
                  style={[
                    styles.barThumb,
                    {
                      width: barThumbWidth,
                      height: barThumbHeight,
                      top: (1 - hsl.a) * squareSize - barThumbHeight / 2,
                    },
                  ]}
                />
              </DragArea>
            </View>

            <View style={styles.showRow}>
              <View style={[styles.showBar, { width: scaleSizeW(38), height: scaleSizeW(25) }]}>
                <Checkerboard width={scaleSizeW(38)} height={scaleSizeW(25)} cell={5} />
                <View
                  style={[StyleSheet.absoluteFill, { backgroundColor: currentColorWithAlpha }]}
                />
              </View>
              <TextInput
                style={[
                  styles.colorInput,
                  {
                    color: theme['c-font'],
                    backgroundColor: theme['c-surface'],
                    borderColor: theme['c-surface-border'],
                  },
                ]}
                value={hexText}
                onChangeText={setHexText}
                onSubmitEditing={handleHexSubmit}
                onBlur={handleHexSubmit}
                placeholder="#RRGGBBAA"
                placeholderTextColor={theme['c-font-label']}
                autoCapitalize="characters"
                autoCorrect={false}
                returnKeyType="done"
              />
            </View>
          </View>
          <View style={{ height: scaleSizeH(24) }} />
        </Animated.View>
      </View>
    )
  }
)

const styles = createStyle({
  overlay: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  mask: {
    backgroundColor: '#000000',
  },
  sheet: {
    borderTopLeftRadius: 14,
    borderTopRightRadius: 14,
    overflow: 'hidden',
    zIndex: 1,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    height: 48,
    paddingHorizontal: 8,
  },
  headerBtn: {
    minWidth: 56,
    height: '100%',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 8,
  },
  headerTitle: {
    flex: 1,
    textAlign: 'center',
    fontWeight: '600',
  },
  body: {
    paddingHorizontal: 24,
    paddingTop: 12,
  },
  bodyHidden: {
    opacity: 0,
  },
  pickerRow: {
    flexDirection: 'row',
  },
  square: {
    borderRadius: 2,
  },
  bar: {
    borderRadius: 2,
  },
  fill: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    borderRadius: 2,
    overflow: 'hidden',
  },
  squareThumb: {
    position: 'absolute',
    borderWidth: 2,
    borderColor: '#cccccc',
    zIndex: 3,
  },
  barThumb: {
    position: 'absolute',
    left: -2,
    borderWidth: 2,
    borderColor: '#cccccc',
    zIndex: 3,
  },
  showRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 16,
  },
  showBar: {
    borderWidth: 1,
    borderColor: '#cccccc',
    overflow: 'hidden',
  },
  colorInput: {
    marginLeft: 12,
    minWidth: 130,
    height: 36,
    borderWidth: 1,
    borderRadius: 4,
    paddingHorizontal: 10,
    paddingVertical: 0,
    fontSize: 14,
  },
})

export default ColorPickerModal
