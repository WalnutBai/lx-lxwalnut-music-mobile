import { memo, useState, useCallback, useMemo, useRef } from 'react'
import {
  KeyboardAvoidingView,
  Platform,
  PanResponder,
  ScrollView,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native'
import { Navigation } from 'react-native-navigation'
import { fromHsv, toHsv } from 'react-native-color-picker'
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg'

import { useI18n } from '@/lang'
import { createStyle } from '@/utils/tools'
import { scaleSizeW, scaleSizeH } from '@/utils/pixelRatio'
import Text from '@/components/common/Text'
import { useBackHandler } from '@/utils/hooks/useBackHandler'

interface ColorPickerModalProps {
  componentId: string
  initialColor: string
  defaultColor: string
  title: string
  onConfirm?: (color: string) => void
  onCancel?: () => void
}

const rgbToHex = (color: string): string => {
  if (!color) return '#ffffff'
  if (color.startsWith('#')) return color
  const rgbMatch = color.match(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/)
  if (!rgbMatch) return color
  const r = parseInt(rgbMatch[1]).toString(16).padStart(2, '0')
  const g = parseInt(rgbMatch[2]).toString(16).padStart(2, '0')
  const b = parseInt(rgbMatch[3]).toString(16).padStart(2, '0')
  const aMatch = color.match(/rgba?\(\s*\d+\s*,\s*\d+\s*,\s*\d+\s*,\s*([\d.]+)\s*\)/)
  if (aMatch) {
    const a = Math.round(parseFloat(aMatch[1]) * 255)
      .toString(16)
      .padStart(2, '0')
    return `#${r}${g}${b}${a}`
  }
  return `#${r}${g}${b}`
}

const clamp = (v: number, min = 0, max = 1) => Math.min(max, Math.max(min, v))

/**
 * 方形调色板（SV 面板 + 横向色相条），纯 SVG 渐变绘制，无需任何图片资源。
 * - 方形区：x 轴=饱和度(左 0 → 右 1)，y 轴=明度(顶 1 → 底 0)，以当前色相为基准底色
 * - 横向色条：色相 0° → 360°（红→黄→绿→青→蓝→品红→红）
 * 手势统一由外层容器接收：按下时按位置锁定活动区域（方形/色条），
 * 拖动期间只更新锁定区域并 clamp 到合法范围；坐标越界（手指滑出容器/屏幕）直接忽略，
 * 因此不会出现事件目标切换导致的乱跳、闪现。
 */
const SquarePicker = ({
  areaWidth,
  hsv,
  onSVChange,
  onHueChange,
}: {
  areaWidth: number
  hsv: { h: number; s: number; v: number }
  onSVChange: (s: number, v: number) => void
  onHueChange: (h: number) => void
}) => {
  const barHeight = scaleSizeH(20)
  const hueGap = scaleSizeH(14)
  // SVG gradient id 在 SVG 文档中全局唯一；弹窗重开/Fast Refresh 时若残留旧实例，
  // fill="url(#xxx)" 会引用到旧渐变导致颜色闪现，故每次挂载生成唯一后缀
  const uid = useRef(Math.random().toString(36).slice(2, 8)).current

  const hueColor = fromHsv({ h: hsv.h, s: 1, v: 1 })

  const getRegion = useCallback(
    (y: number): 'sv' | 'hue' | null => {
      if (y >= 0 && y <= areaWidth) return 'sv'
      const hueTop = areaWidth + hueGap
      if (y >= hueTop && y <= hueTop + barHeight) return 'hue'
      return null
    },
    [areaWidth, hueGap, barHeight]
  )

  // 手指越界容差（dp）：允许略微滑出区域边界仍可拖到边缘值（v=0 / hue=360），
  // 超出容差说明手指已离开该区域或滑出屏幕，直接丢弃该次事件，指示点定格不乱跳
  const TOUCH_TOLERANCE = scaleSizeH(24)

  // 用「容器内相对坐标」计算颜色。注意：不能直接用 onTouchMove 的 locationX/locationY——
  // Android 上手指出界后事件目标会被系统切换成更大的父视图，locationX/Y 会变成相对父级
  // 的坐标（突然偏移上百 px），导致指示点狂跳。因此按下时记录起点相对坐标 + 屏幕坐标，
  // 移动时用「起点相对坐标 + 屏幕位移」反推容器内位置（moveX/pageX 是屏幕坐标，与事件目标无关）。
  const applyCoord = useCallback(
    (rx: number, ry: number, region: 'sv' | 'hue') => {
      // 坐标异常（滑出屏幕后可能爆出 NaN / 巨大值）直接忽略
      if (!Number.isFinite(rx) || !Number.isFinite(ry)) return
      // 横向滑出容器（左右出屏幕）→ 丢弃，指示点停在原地
      if (rx < 0 || rx > areaWidth) return
      if (region === 'sv') {
        // 纵向只允许在方形区域内（带容差），滑到下方色条/外面则停止更新
        if (ry < -TOUCH_TOLERANCE || ry > areaWidth + TOUCH_TOLERANCE) return
        const s = clamp(rx / areaWidth)
        const v = clamp(1 - ry / areaWidth)
        onSVChange(s, v)
      } else {
        // 色条区域（带容差），滑出去则停止更新
        const hueTop = areaWidth + hueGap
        if (ry < hueTop - TOUCH_TOLERANCE || ry > hueTop + barHeight + TOUCH_TOLERANCE) return
        // 注意：hue 为 0~360 的角度值，rx/areaWidth 是 0~1 占比，必须乘 360
        const h = clamp((rx / areaWidth) * 360, 0, 360)
        onHueChange(h)
      }
    },
    [areaWidth, hueGap, barHeight, onSVChange, onHueChange]
  )

  // 按下时的起点信息：容器内相对坐标 + 当时的屏幕坐标
  const startRef = useRef<{
    rx: number
    ry: number
    pageX: number
    pageY: number
    region: 'sv' | 'hue' | null
  }>({
    rx: 0,
    ry: 0,
    pageX: 0,
    pageY: 0,
    region: null,
  })

  // PanResponder 锁死触摸目标：无论手指滑到哪里，事件都持续回传本容器，
  // 从机制上杜绝「出界后目标切换成父视图」导致的坐标乱跳。
  const panResponder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: () => true,
        onPanResponderTerminationRequest: () => false,
        onPanResponderGrant: (evt) => {
          const { locationX, locationY } = evt.nativeEvent
          const region = getRegion(locationY)
          if (!region) return
          startRef.current = {
            rx: locationX,
            ry: locationY,
            pageX: evt.nativeEvent.pageX,
            pageY: evt.nativeEvent.pageY,
            region,
          }
          applyCoord(locationX, locationY, region)
        },
        onPanResponderMove: (_evt, gestureState) => {
          const s = startRef.current
          if (!s.region) return
          applyCoord(
            s.rx + (gestureState.moveX - s.pageX),
            s.ry + (gestureState.moveY - s.pageY),
            s.region
          )
        },
        onPanResponderRelease: () => {
          startRef.current.region = null
        },
        onPanResponderTerminate: () => {
          startRef.current.region = null
        },
      }),
    [getRegion, applyCoord]
  )

  const indicatorSize = scaleSizeW(16)
  const svLeft = hsv.s * areaWidth - indicatorSize / 2
  const svTop = (1 - hsv.v) * areaWidth - indicatorSize / 2
  const hueLeft = (hsv.h / 360) * areaWidth - indicatorSize / 2

  // 注意：提前返回必须放在所有 hooks 之后，否则 hooks 数量随渲染变化，
  // 会报 "Rendered more hooks than during the previous render"
  if (areaWidth <= 0) return <View style={{ height: scaleSizeH(200) }} />

  return (
    <View
      style={{ width: areaWidth, height: areaWidth + hueGap + barHeight }}
      {...panResponder.panHandlers}
    >
      {/* 方形 SV 面板 */}
      <View
        pointerEvents="none"
        style={{ width: areaWidth, height: areaWidth, borderRadius: 4, overflow: 'hidden' }}
      >
        <Svg width={areaWidth} height={areaWidth} style={{ position: 'absolute' }}>
          <Defs>
            <LinearGradient id={`svSat-${uid}`} x1="0" y1="0" x2="1" y2="0">
              <Stop offset="0" stopColor="#ffffff" stopOpacity={1} />
              <Stop offset="1" stopColor="#ffffff" stopOpacity={0} />
            </LinearGradient>
            <LinearGradient id={`svVal-${uid}`} x1="0" y1="0" x2="0" y2="1">
              <Stop offset="0" stopColor="#000000" stopOpacity={0} />
              <Stop offset="1" stopColor="#000000" stopOpacity={1} />
            </LinearGradient>
          </Defs>
          <Rect x={0} y={0} width={areaWidth} height={areaWidth} fill={hueColor} />
          <Rect x={0} y={0} width={areaWidth} height={areaWidth} fill={`url(#svSat-${uid})`} />
          <Rect x={0} y={0} width={areaWidth} height={areaWidth} fill={`url(#svVal-${uid})`} />
        </Svg>
        <View
          pointerEvents="none"
          style={{
            position: 'absolute',
            width: indicatorSize,
            height: indicatorSize,
            borderRadius: indicatorSize / 2,
            left: svLeft,
            top: svTop,
            backgroundColor: fromHsv(hsv),
            borderWidth: 2,
            borderColor: '#ffffff',
            shadowColor: '#000000',
            shadowOpacity: 0.35,
            shadowRadius: 2,
            elevation: 2,
          }}
        />
      </View>

      {/* 横向色相条 */}
      <View
        pointerEvents="none"
        style={{
          width: areaWidth,
          height: barHeight,
          marginTop: hueGap,
          borderRadius: 4,
          overflow: 'hidden',
        }}
      >
        <Svg width={areaWidth} height={barHeight} style={{ position: 'absolute' }}>
          <Defs>
            <LinearGradient id={`svHue-${uid}`} x1="0" y1="0" x2="1" y2="0">
              <Stop offset="0%" stopColor="#ff0000" />
              <Stop offset="16.6%" stopColor="#ffff00" />
              <Stop offset="33.3%" stopColor="#00ff00" />
              <Stop offset="50%" stopColor="#00ffff" />
              <Stop offset="66.6%" stopColor="#0000ff" />
              <Stop offset="83.3%" stopColor="#ff00ff" />
              <Stop offset="100%" stopColor="#ff0000" />
            </LinearGradient>
          </Defs>
          <Rect x={0} y={0} width={areaWidth} height={barHeight} fill={`url(#svHue-${uid})`} />
        </Svg>
        <View
          pointerEvents="none"
          style={{
            position: 'absolute',
            width: indicatorSize,
            height: barHeight,
            left: hueLeft,
            top: 0,
            borderWidth: 2,
            borderColor: '#ffffff',
            borderRadius: 3,
            shadowColor: '#000000',
            shadowOpacity: 0.35,
            shadowRadius: 2,
            elevation: 2,
          }}
        />
      </View>
    </View>
  )
}

const ColorPickerModal = memo(
  ({
    componentId,
    initialColor,
    defaultColor,
    title,
    onConfirm,
    onCancel,
  }: ColorPickerModalProps) => {
    const t = useI18n()
    const hexInitialColor = rgbToHex(initialColor || '#ffffff')
    const hexDefaultColor = rgbToHex(defaultColor || '#ffffff')
    const [hsv, setHsv] = useState(() => toHsv(hexInitialColor))
    const [color, setColor] = useState(hexInitialColor)
    const [areaWidth, setAreaWidth] = useState(0)

    const handleClose = useCallback(() => {
      void Navigation.dismissOverlay(componentId)
    }, [componentId])

    const handleConfirm = useCallback(() => {
      onConfirm?.(color)
      handleClose()
    }, [color, onConfirm, handleClose])

    const handleCancel = useCallback(() => {
      onCancel?.()
      handleClose()
    }, [onCancel, handleClose])

    const handleReset = useCallback(() => {
      setColor(hexDefaultColor)
      setHsv(toHsv(hexDefaultColor))
    }, [hexDefaultColor])

    useBackHandler(() => {
      handleCancel()
      return true
    })

    const handleSVChange = useCallback((s: number, v: number) => {
      setHsv((prev) => {
        const next = { ...prev, s, v }
        setColor(fromHsv(next))
        return next
      })
    }, [])

    const handleHueChange = useCallback((h: number) => {
      setHsv((prev) => {
        const next = { ...prev, h }
        setColor(fromHsv(next))
        return next
      })
    }, [])

    const handleHexInput = useCallback((text: string) => {
      const trimmed = text.trim()
      if (/^#[0-9a-fA-F]{6}$/.test(trimmed) || /^#[0-9a-fA-F]{8}$/.test(trimmed)) {
        setColor(trimmed)
        setHsv(toHsv(trimmed))
      } else {
        setColor(text)
      }
    }, [])

    return (
      <KeyboardAvoidingView
        style={styles.overlay}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        keyboardVerticalOffset={scaleSizeH(12)}
      >
        <View style={styles.modalView}>
          <View style={styles.modalHeader} />
          <ScrollView
            style={styles.container}
            contentContainerStyle={styles.containerContent}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
          >
            <Text style={[styles.title, { color: '#212121' }]}>{title}</Text>

            <View
              style={styles.pickerContainer}
              onLayout={(e) => {
                const w = e.nativeEvent.layout.width
                setAreaWidth((prev) => (prev === w ? prev : w))
              }}
            >
              <SquarePicker
                areaWidth={areaWidth}
                hsv={hsv}
                onSVChange={handleSVChange}
                onHueChange={handleHueChange}
              />
            </View>

            <View style={[styles.hexRow, { borderBottomColor: '#e0e0e0' }]}>
              <View style={[styles.previewColor, { backgroundColor: color }]} />
              <TextInput
                style={[styles.hexInput, { color: '#212121', backgroundColor: '#f5f5f5' }]}
                value={color}
                onChangeText={handleHexInput}
                placeholder="#RRGGBB"
                placeholderTextColor="#999999"
                autoCapitalize="none"
                autoCorrect={false}
              />
            </View>

            <View style={styles.btnRow}>
              <TouchableOpacity
                style={[styles.btn, { backgroundColor: '#f5f5f5' }]}
                onPress={handleReset}
              >
                <Text color="#212121">{t('btn_reset')}</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.btn, { backgroundColor: '#f5f5f5' }]}
                onPress={handleCancel}
              >
                <Text color="#212121">{t('btn_cancel')}</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.btn, { backgroundColor: '#4daf7c' }]}
                onPress={handleConfirm}
              >
                <Text color="#fff">{t('btn_confirm')}</Text>
              </TouchableOpacity>
            </View>
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    )
  }
)

const styles = createStyle({
  overlay: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: 'rgba(50,50,50,.3)',
  },
  modalView: {
    maxWidth: '92%',
    minWidth: 300,
    maxHeight: '82%',
    backgroundColor: '#ffffff',
    borderRadius: 4,
    elevation: 3,
  },
  modalHeader: {
    height: 20,
    backgroundColor: '#f0f0f0',
    borderTopLeftRadius: 4,
    borderTopRightRadius: 4,
  },
  container: {
    flexGrow: 0,
    flexShrink: 1,
    marginHorizontal: scaleSizeW(15),
  },
  containerContent: {
    paddingVertical: scaleSizeH(15),
  },
  title: {
    fontSize: scaleSizeW(16),
    textAlign: 'center',
    fontWeight: 'bold',
    marginBottom: scaleSizeH(12),
  },
  pickerContainer: {
    width: '100%',
    maxWidth: 300,
    alignSelf: 'center',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: scaleSizeH(8),
  },
  hexRow: {
    flexDirection: 'row',
    alignItems: 'center',
    borderBottomWidth: 1,
    paddingVertical: scaleSizeH(12),
    marginBottom: scaleSizeH(12),
  },
  previewColor: {
    width: scaleSizeW(32),
    height: scaleSizeW(32),
    borderRadius: 4,
    borderWidth: 1,
    borderColor: 'rgba(128,128,128,0.3)',
    marginRight: scaleSizeW(12),
  },
  hexInput: {
    flex: 1,
    minWidth: 0,
    height: scaleSizeH(44),
    borderRadius: 4,
    paddingHorizontal: scaleSizeW(12),
    fontSize: scaleSizeW(14),
  },
  btnRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: scaleSizeW(10),
  },
  btn: {
    flex: 1,
    paddingVertical: scaleSizeH(12),
    borderRadius: 4,
    alignItems: 'center',
  },
})

export default ColorPickerModal
