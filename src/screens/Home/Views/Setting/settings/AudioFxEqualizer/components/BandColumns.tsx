import { memo, useCallback, useMemo, useRef } from 'react'
import { PanResponder, StyleSheet, View } from 'react-native'
import Text from '@/components/common/Text'
import { useAk } from '../../../prts/useAk'

const RAIL_H = 186
const VALUE_H = 18
const FREQ_H = 18
const THUMB = 12
const FILL_W = 10

interface BandProps {
  index: number
  label: string
  value: number
  min: number
  max: number
  step: number
  railH: number
  dense: boolean
  onChange: (index: number, value: number) => void
}

const formatValue = (value: number, dense: boolean): string => {
  const db = value / 100
  if (dense) return `${db > 0 ? '+' : ''}${Math.round(db)}`
  return `${db > 0 ? '+' : ''}${db.toFixed(1)}`
}

const Band = memo(({ index, label, value, min, max, step, railH, dense, onChange }: BandProps) => {
  const { ak, s } = useAk()

  const live = useRef({ min, max, step, railH, onChange, index })
  live.current = { min, max, step, railH, onChange, index }
  const current = useRef(value)
  current.current = value

  const apply = useCallback((y: number) => {
    const cfg = live.current
    const clamped = Math.max(0, Math.min(cfg.railH, y))
    const raw = cfg.max - (clamped / cfg.railH) * (cfg.max - cfg.min)
    const snapped = Math.round(raw / cfg.step) * cfg.step
    const next = Math.max(cfg.min, Math.min(cfg.max, snapped))
    if (next === current.current) return
    current.current = next
    cfg.onChange(cfg.index, next)
  }, [])

  const pan = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: () => true,
        onPanResponderTerminationRequest: () => false,
        onPanResponderGrant: (e) => {
          apply(e.nativeEvent.locationY)
        },
        onPanResponderMove: (e) => {
          apply(e.nativeEvent.locationY)
        },
      }),
    [apply]
  )

  const ratio = (max - value) / (max - min)
  const fillTop = Math.min(ratio, 0.5) * railH
  const fillH = Math.abs(ratio - 0.5) * railH
  const thumbTop = ratio * railH - s(THUMB) / 2
  const zero = value === 0

  const nudge = (dir: number) => {
    const next = Math.max(min, Math.min(max, value + dir * step))
    if (next !== value) onChange(index, next)
  }

  return (
    <View style={{ alignItems: 'center', paddingHorizontal: s(4) }}>
      <View style={{ height: s(VALUE_H), justifyContent: 'center' }}>
        <Text
          size={dense ? 8 : 9}
          color={zero ? ak.fgSubtle : ak.accent}
          numberOfLines={1}
          style={{ fontFamily: 'monospace', fontWeight: '700', letterSpacing: s(9) * 0.02 }}
        >
          {formatValue(value, dense)}
        </Text>
      </View>

      <View
        {...pan.panHandlers}
        accessible
        accessibilityRole="adjustable"
        accessibilityLabel={label}
        accessibilityValue={{ min, max, now: value, text: `${formatValue(value, false)} dB` }}
        accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
        onAccessibilityAction={(e) => {
          if (e.nativeEvent.actionName === 'increment') nudge(1)
          else if (e.nativeEvent.actionName === 'decrement') nudge(-1)
        }}
        style={{ width: '100%', height: railH }}
      >
        <View
          pointerEvents="none"
          style={{
            position: 'absolute',
            left: '50%',
            top: 0,
            bottom: 0,
            width: StyleSheet.hairlineWidth,
            backgroundColor: ak.borderSubtle,
          }}
        />
        <View
          pointerEvents="none"
          style={{
            position: 'absolute',
            left: '50%',
            marginLeft: -s(FILL_W) / 2,
            width: s(FILL_W),
            top: fillTop,
            height: fillH,
            backgroundColor: ak.accent,
          }}
        />
        <View
          pointerEvents="none"
          style={{
            position: 'absolute',
            left: '50%',
            marginLeft: -s(THUMB) / 2,
            top: thumbTop,
            width: s(THUMB),
            height: s(THUMB),
            backgroundColor: ak.accent,
            borderWidth: StyleSheet.hairlineWidth,
            borderColor: ak.accentFg,
          }}
        />
      </View>

      <View style={{ height: s(FREQ_H), justifyContent: 'center' }}>
        <Text
          size={dense ? 8 : 9}
          color={ak.fgMuted}
          numberOfLines={1}
          style={{ fontFamily: 'monospace', fontWeight: '700', letterSpacing: s(9) * 0.02 }}
        >
          {label}
        </Text>
      </View>
    </View>
  )
})

interface Props {
  freqs: string[]
  levels: number[]
  range: [number, number]
  step: number
  onChange: (index: number, value: number) => void
}

const DashedLine = ({ color, top }: { color: string; top: number }) => {
  const { s } = useAk()
  const segments = useMemo(() => Array.from({ length: 52 }, (_, i) => i), [])
  return (
    <View
      pointerEvents="none"
      style={{
        position: 'absolute',
        left: 0,
        right: 0,
        top,
        height: 1,
        flexDirection: 'row',
        overflow: 'hidden',
      }}
    >
      {segments.map((i) => (
        <View
          key={i}
          style={{
            width: s(5),
            height: 1,
            marginRight: s(4),
            backgroundColor: color,
            opacity: 0.75,
          }}
        />
      ))}
    </View>
  )
}

export default memo(({ freqs, levels, range, step, onChange }: Props) => {
  const { ak, s } = useAk()
  const railH = s(RAIL_H)
  const dense = freqs.length > 6
  const [min, max] = range
  const top = s(VALUE_H) + railH / 2

  const scale = useMemo(() => {
    const topValue = max / 100
    const mid = topValue / 2
    return [
      `+${topValue.toFixed(0)}`,
      `+${mid.toFixed(1)}`,
      '0',
      `-${mid.toFixed(1)}`,
      `-${Math.abs(min / 100).toFixed(0)}`,
    ]
  }, [min, max])

  return (
    <View>
      <View style={{ flexDirection: 'row' }}>
        <View style={{ width: s(26), paddingTop: s(VALUE_H), paddingBottom: s(FREQ_H) }}>
          <View style={{ height: railH, justifyContent: 'space-between', alignItems: 'flex-end' }}>
            {scale.map((label, i) => (
              <View key={i} style={{ flexDirection: 'row', alignItems: 'center' }}>
                <Text
                  size={8}
                  color={i === 2 ? ak.accent : ak.fgSubtle}
                  style={{ fontFamily: 'monospace', fontWeight: '700' }}
                >
                  {label}
                </Text>
                <View
                  style={{
                    width: s(3),
                    height: StyleSheet.hairlineWidth,
                    marginLeft: s(4),
                    backgroundColor: ak.borderSubtle,
                  }}
                />
              </View>
            ))}
          </View>
        </View>

        <View style={{ flexGrow: 1, flexShrink: 1, flexBasis: 0 }}>
          <DashedLine color={ak.fgSubtle} top={top} />
          <View style={{ flexDirection: 'row' }}>
            {freqs.map((label, i) => (
              <View
                key={i}
                style={{
                  flexGrow: 1,
                  flexShrink: 1,
                  flexBasis: 0,
                  borderLeftWidth: i === 0 ? 0 : StyleSheet.hairlineWidth,
                  borderLeftColor: ak.borderSubtle,
                }}
              >
                <Band
                  index={i}
                  label={label}
                  value={levels[i] ?? 0}
                  min={min}
                  max={max}
                  step={step}
                  railH={railH}
                  dense={dense}
                  onChange={onChange}
                />
              </View>
            ))}
          </View>
        </View>
      </View>

      <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: s(6) }}>
        <View
          style={{ width: s(2), height: s(8), backgroundColor: ak.accent, marginRight: s(6) }}
        />
        <Text
          size={8}
          color={ak.fgSubtle}
          style={{ fontFamily: 'monospace', fontWeight: '700', letterSpacing: s(8) * 0.16 }}
        >
          DRAG COLUMN · 1 dB STEP
        </Text>
      </View>
    </View>
  )
})
