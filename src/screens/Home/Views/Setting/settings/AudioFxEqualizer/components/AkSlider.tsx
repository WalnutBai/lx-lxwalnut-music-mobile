import { memo, useCallback, useMemo, useRef, useState } from 'react'
import { PanResponder, StyleSheet, View } from 'react-native'
import { useAk } from '../../../prts/useAk'

const TRACK_H = 4
const THUMB = 12
const BOX_H = 40

interface Props {
  value: number
  min: number
  max: number
  step: number
  label: string
  valueText: string
  onChange: (value: number) => void
  onRelease: () => void
}

export default memo(({ value, min, max, step, label, valueText, onChange, onRelease }: Props) => {
  const { ak, s } = useAk()
  const [width, setWidth] = useState(0)

  const live = useRef({ min, max, step, width, onChange, onRelease })
  live.current = { min, max, step, width, onChange, onRelease }
  const current = useRef(value)
  current.current = value

  const apply = useCallback((x: number) => {
    const cfg = live.current
    if (cfg.width <= 0) return
    const ratio = Math.max(0, Math.min(1, x / cfg.width))
    const raw = cfg.min + ratio * (cfg.max - cfg.min)
    const snapped = Math.round(raw / cfg.step) * cfg.step
    const next = Math.max(cfg.min, Math.min(cfg.max, snapped))
    if (next === current.current) return
    current.current = next
    cfg.onChange(next)
  }, [])

  const pan = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: () => true,
        onPanResponderTerminationRequest: () => false,
        onPanResponderGrant: (e) => {
          apply(e.nativeEvent.locationX)
        },
        onPanResponderMove: (e) => {
          apply(e.nativeEvent.locationX)
        },
        onPanResponderRelease: () => {
          live.current.onRelease()
        },
        onPanResponderTerminate: () => {
          live.current.onRelease()
        },
      }),
    [apply]
  )

  const ratio = max > min ? (value - min) / (max - min) : 0
  const pct = Math.max(0, Math.min(100, ratio * 100))
  const thumbLeft = Math.max(0, Math.min(width - s(THUMB), (width * pct) / 100 - s(THUMB) / 2))

  return (
    <View
      {...pan.panHandlers}
      accessible
      accessibilityRole="adjustable"
      accessibilityLabel={label}
      accessibilityValue={{ min, max, now: value, text: valueText }}
      accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
      onAccessibilityAction={(e) => {
        const name = e.nativeEvent.actionName
        const dir = name === 'increment' ? 1 : name === 'decrement' ? -1 : 0
        if (!dir) return
        const next = Math.max(min, Math.min(max, value + dir * step))
        if (next !== value) {
          onChange(next)
          onRelease()
        }
      }}
      style={{ height: s(BOX_H), justifyContent: 'center' }}
    >
      <View
        onLayout={(e) => {
          setWidth(e.nativeEvent.layout.width)
        }}
        style={{ height: s(BOX_H), justifyContent: 'center' }}
      >
        <View pointerEvents="none" style={{ height: s(TRACK_H), backgroundColor: ak.surface3 }} />
        <View
          pointerEvents="none"
          style={{
            position: 'absolute',
            left: 0,
            top: 0,
            bottom: 0,
            justifyContent: 'center',
            width: `${pct}%`,
          }}
        >
          <View style={{ height: s(TRACK_H), backgroundColor: ak.accent }} />
        </View>
        <View
          pointerEvents="none"
          style={{
            position: 'absolute',
            top: 0,
            bottom: 0,
            left: thumbLeft,
            justifyContent: 'center',
          }}
        >
          <View
            style={{
              width: s(THUMB),
              height: s(THUMB),
              backgroundColor: ak.accent,
              borderWidth: StyleSheet.hairlineWidth,
              borderColor: ak.accentFg,
            }}
          />
        </View>
      </View>
    </View>
  )
})
