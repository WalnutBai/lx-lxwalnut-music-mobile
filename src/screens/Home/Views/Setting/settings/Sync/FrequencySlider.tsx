import { memo, useCallback, useMemo, useRef, useState } from 'react'
import { PanResponder, Vibration, View } from 'react-native'

import Text from '@/components/common/Text'
import { useAk } from '../../prts/useAk'

export const SYNC_FREQUENCY_OPTIONS = [
  { id: 'off', label: '关闭' },
  { id: 'startup', label: '启动更新' },
  { id: 'daily', label: '每天更新' },
  { id: 'weekly', label: '每周更新' },
  { id: 'realtime', label: '实时更新' },
] as const

export type SyncFrequencyId = (typeof SYNC_FREQUENCY_OPTIONS)[number]['id']

interface Props {
  label: string
  value: string
  onChange: (id: SyncFrequencyId) => void
}

const DOT = 8
const ACTIVE_DOT = 14
const HALO = 24
const ROW_H = 26

const vibrate = () => {
  try {
    Vibration.vibrate(12)
  } catch {}
}

export default memo(({ label, value, onChange }: Props) => {
  const { ak, s } = useAk()
  const [trackW, setTrackW] = useState(0)
  const count = SYNC_FREQUENCY_OPTIONS.length
  const lastIndex = count - 1
  const activeIndex = Math.max(
    0,
    SYNC_FREQUENCY_OPTIONS.findIndex((item) => item.id === value)
  )
  const indexRef = useRef(activeIndex)
  indexRef.current = activeIndex
  const trackWRef = useRef(trackW)
  trackWRef.current = trackW
  const onChangeRef = useRef(onChange)
  onChangeRef.current = onChange
  const trackRef = useRef<any>(null)
  const originXRef = useRef(0)

  const pick = useCallback((x: number) => {
    const width = trackWRef.current
    if (width <= 0) return
    const clamped = Math.min(width - 1, Math.max(0, x))
    const next = Math.min(lastIndex, Math.floor((clamped / width) * count))
    if (next === indexRef.current) return
    indexRef.current = next
    vibrate()
    onChangeRef.current(SYNC_FREQUENCY_OPTIONS[next].id)
  }, [count, lastIndex])

  const pickPageX = useCallback(
    (pageX: number) => {
      pick(pageX - originXRef.current)
    },
    [pick]
  )

  const pan = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onStartShouldSetPanResponderCapture: () => true,
        onMoveShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponderCapture: () => true,
        onPanResponderTerminationRequest: () => false,
        onShouldBlockNativeResponder: () => true,
        onPanResponderGrant: (e) => pickPageX(e.nativeEvent.pageX),
        onPanResponderMove: (e) => pickPageX(e.nativeEvent.pageX),
      }),
    [pickPageX]
  )

  const handleLayout = useCallback(() => {
    const node = trackRef.current
    if (!node?.measureInWindow) return
    node.measureInWindow((x: number, _y: number, w: number) => {
      originXRef.current = x
      if (w > 0 && Math.abs(w - trackWRef.current) > 1) {
        trackWRef.current = w
        setTrackW(w)
      }
    })
  }, [])

  const dot = s(DOT)
  const activeDot = s(ACTIVE_DOT)
  const halo = s(HALO)
  const rowH = s(ROW_H)
  const fillPct = (activeIndex / lastIndex) * 100

  return (
    <View style={{ paddingHorizontal: s(14), paddingTop: s(4), paddingBottom: s(4) }}>
      <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: s(8) }}>
        <Text size={14} color={ak.fg} numberOfLines={1} style={{ fontWeight: '700' }}>
          {label}
        </Text>
      </View>
      <View
        ref={trackRef}
        style={{ marginTop: s(12) }}
        onLayout={handleLayout}
        {...pan.panHandlers}
      >
        <View pointerEvents="none" style={{ height: rowH, justifyContent: 'center' }}>
          <View
            style={{
              position: 'absolute',
              left: '10%',
              width: '80%',
              height: s(2),
              borderRadius: s(1),
              backgroundColor: ak.border,
            }}
          >
            <View
              style={{
                width: `${fillPct}%`,
                height: s(2),
                borderRadius: s(1),
                backgroundColor: ak.accent,
              }}
            />
          </View>
          <View style={{ flexDirection: 'row' }}>
            {SYNC_FREQUENCY_OPTIONS.map((option, index) => {
              const active = index === activeIndex
              return (
                <View
                  key={option.id}
                  style={{ flex: 1, height: rowH, alignItems: 'center', justifyContent: 'center' }}
                >
                  {active ? (
                    <View
                      style={{
                        width: halo,
                        height: halo,
                        borderRadius: halo / 2,
                        backgroundColor: ak.accentSubtle,
                        alignItems: 'center',
                        justifyContent: 'center',
                      }}
                    >
                      <View
                        style={{
                          width: activeDot,
                          height: activeDot,
                          borderRadius: activeDot / 2,
                          backgroundColor: ak.accent,
                          alignItems: 'center',
                          justifyContent: 'center',
                        }}
                      >
                        <View
                          style={{
                            width: activeDot / 3,
                            height: activeDot / 3,
                            borderRadius: activeDot / 6,
                            backgroundColor: ak.accentFg,
                          }}
                        />
                      </View>
                    </View>
                  ) : (
                    <View
                      style={{
                        width: dot,
                        height: dot,
                        borderRadius: dot / 2,
                        backgroundColor: ak.borderStrong,
                      }}
                    />
                  )}
                </View>
              )
            })}
          </View>
        </View>
        <View pointerEvents="none" style={{ flexDirection: 'row', marginTop: s(4) }}>
          {SYNC_FREQUENCY_OPTIONS.map((option, index) => (
            <View key={option.id} style={{ flex: 1, alignItems: 'center' }}>
              <Text
                size={10}
                color={index === activeIndex ? ak.accent : ak.fgMuted}
                numberOfLines={1}
                style={{
                  textAlign: 'center',
                  fontWeight: index === activeIndex ? '700' : '400',
                }}
              >
                {option.label}
              </Text>
            </View>
          ))}
        </View>
      </View>
    </View>
  )
})
