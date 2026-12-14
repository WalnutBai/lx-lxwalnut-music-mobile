import {
  forwardRef,
  memo,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from 'react'
import { PanResponder, Pressable, ScrollView, View } from 'react-native'
import { useWindowSize } from '@/utils/hooks'
import Svg, { Circle, Defs, LinearGradient, Stop } from 'react-native-svg'

import AnimatedSlideUpPanel, {
  type AnimatedSlideUpPanelType,
} from '@/components/common/AnimatedSlideUpPanel'
import Text from '@/components/common/Text'
import { SheetFrame, useSheetPalette } from '@/components/common/menu/sheetKit'
import { useSettingValue } from '@/store/setting/hook'
import { updateSetting } from '@/core/common'
import { toast } from '@/utils/tools'
import { useI18n } from '@/lang'
import {
  cancelTimeoutExit,
  pauseTimeoutExit,
  resumeTimeoutExit,
  startTimeoutExit,
  stopTimeoutExit,
  useTimeoutExitTimeInfo,
} from '@/core/player/timeoutExit'
import { formatClock } from './Clock'
import useTimeInfo from './useTimeInfo'

export { useTimeInfo }

export interface TimeoutExitEditModalType {
  show: () => void
}

interface TimeoutExitEditModalProps {
  timeInfo: ReturnType<typeof useTimeInfo>
}

const MAX_MINUTES = 1440
const PRESETS = [15, 30, 45, 60, 90, 120]
const TICK_VALUES = [15, 30, 45, 60, 120, 240, 480, 720, 1440]
const TICK_POS = [2, 10, 17, 25, 38, 53, 68, 80, 95]
const TICK_LABELS = ['15M', '30M', '45M', '1H', '2H', '4H', '8H', '12H', '24H']
const RING_SIZE = 162
const RING_R = 74
const RING_C = 2 * Math.PI * RING_R

const clampMinutes = (value: number) =>
  Math.min(MAX_MINUTES, Math.max(1, Math.trunc(Number.isFinite(value) ? value : 30)))

const posOf = (minute: number) => {
  if (minute <= TICK_VALUES[0]) return (TICK_POS[0] * minute) / TICK_VALUES[0]
  for (let i = 1; i < TICK_VALUES.length; i++) {
    if (minute <= TICK_VALUES[i]) {
      const span = TICK_VALUES[i] - TICK_VALUES[i - 1]
      const ratio = (minute - TICK_VALUES[i - 1]) / span
      return TICK_POS[i - 1] + (TICK_POS[i] - TICK_POS[i - 1]) * ratio
    }
  }
  return 100
}

const minuteOf = (percent: number) => {
  if (percent <= TICK_POS[0]) return Math.max(1, (TICK_VALUES[0] * percent) / TICK_POS[0])
  for (let i = 1; i < TICK_POS.length; i++) {
    if (percent <= TICK_POS[i]) {
      const span = TICK_POS[i] - TICK_POS[i - 1]
      const ratio = (percent - TICK_POS[i - 1]) / span
      return TICK_VALUES[i - 1] + (TICK_VALUES[i] - TICK_VALUES[i - 1]) * ratio
    }
  }
  return MAX_MINUTES
}

const labelOf = (minute: number) => {
  if (minute < 60) return `${minute}M`
  const hour = Math.floor(minute / 60)
  const rest = minute % 60
  return rest ? `${hour}H${rest}M` : `${hour}H`
}

const useTimerArmed = (extraActive: boolean) => {
  const info = useTimeoutExitTimeInfo()
  const playedRef = useRef(info.isPlayedStop)
  playedRef.current = info.isPlayedStop
  const [armed, setArmed] = useState(() => info.time >= 0 || info.isPlayedStop || extraActive)
  useEffect(() => {
    const next = info.time >= 0 || info.isPlayedStop || extraActive
    setArmed((prev) => (prev === next ? prev : next))
  }, [info.time, info.isPlayedStop, extraActive])
  return { armed, playedRef }
}

const TimerRing = memo(({ totalSeconds }: { totalSeconds: number }) => {
  const { s, palette } = useSheetPalette()
  const timer = useTimeoutExitTimeInfo()
  const armed = timer.time >= 0 || timer.isPlayedStop
  const displayClock = armed ? formatClock(timer.time) : formatClock(totalSeconds)
  const remaining = armed ? timer.time : totalSeconds
  const ringProgress = Math.max(0, Math.min(1, totalSeconds > 0 ? remaining / totalSeconds : 0))

  return (
    <View style={{ width: s(RING_SIZE), height: s(RING_SIZE) }}>
      <Svg width={s(RING_SIZE)} height={s(RING_SIZE)} viewBox={`0 0 ${RING_SIZE} ${RING_SIZE}`}>
        <Defs>
          <LinearGradient id="timerRing" x1="0" y1="0" x2="1" y2="1">
            <Stop offset="0" stopColor={palette.accent} stopOpacity="1" />
            <Stop offset="1" stopColor={palette.accent} stopOpacity="0.45" />
          </LinearGradient>
        </Defs>
        <Circle
          cx={RING_SIZE / 2}
          cy={RING_SIZE / 2}
          r={RING_R}
          stroke={palette.chip}
          strokeWidth={13}
          fill="none"
        />
        <Circle
          cx={RING_SIZE / 2}
          cy={RING_SIZE / 2}
          r={RING_R}
          stroke="url(#timerRing)"
          strokeWidth={13}
          strokeLinecap="round"
          fill="none"
          strokeDasharray={RING_C}
          strokeDashoffset={RING_C * (1 - ringProgress)}
          transform={`rotate(-90 ${RING_SIZE / 2} ${RING_SIZE / 2})`}
        />
      </Svg>
      <View
        style={{
          position: 'absolute',
          left: 0,
          right: 0,
          top: 0,
          bottom: 0,
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <Text
          size={displayClock.length > 5 ? s(22) : s(30)}
          color={armed ? palette.fg : palette.fg2}
          numberOfLines={1}
          style={{ fontWeight: '600' }}
        >
          {displayClock}
        </Text>
        <Text size={11} color={palette.fg2} style={{ marginTop: s(5) }}>
          后停止播放
        </Text>
      </View>
    </View>
  )
})

const Timeline = ({
  minutes,
  onChange,
}: {
  minutes: number
  onChange: (value: number) => void
}) => {
  const { s, palette } = useSheetPalette()
  const [width, setWidth] = useState(0)
  const widthRef = useRef(0)
  widthRef.current = width
  const onChangeRef = useRef(onChange)
  onChangeRef.current = onChange

  const percent = posOf(minutes)

  const pan = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: () => true,
        onPanResponderTerminationRequest: () => false,
        onPanResponderGrant: (e) => {
          const w = widthRef.current
          if (w <= 0) return
          const p = Math.max(0, Math.min(100, (e.nativeEvent.locationX / w) * 100))
          onChangeRef.current(clampMinutes(Math.round(minuteOf(p))))
        },
        onPanResponderMove: (e) => {
          const w = widthRef.current
          if (w <= 0) return
          const p = Math.max(0, Math.min(100, (e.nativeEvent.locationX / w) * 100))
          onChangeRef.current(clampMinutes(Math.round(minuteOf(p))))
        },
      }),
    []
  )

  return (
    <View style={{ marginTop: s(14) }}>
      <View style={{ height: s(14) }} pointerEvents="none">
        {TICK_LABELS.map((label, index) => (
          <Text
            key={label}
            size={10}
            color={palette.fg2}
            numberOfLines={1}
            style={{
              position: 'absolute',
              left: `${TICK_POS[index]}%`,
              width: s(30),
              marginLeft: -s(15),
              textAlign: 'center',
            }}
          >
            {label}
          </Text>
        ))}
      </View>

      <View
        {...pan.panHandlers}
        accessible
        accessibilityRole="adjustable"
        accessibilityLabel="定时时长"
        accessibilityValue={{ min: 1, max: MAX_MINUTES, now: minutes, text: labelOf(minutes) }}
        onLayout={(e) => {
          setWidth(e.nativeEvent.layout.width)
        }}
        style={{ height: s(28), marginTop: s(6), justifyContent: 'center' }}
      >
        <View
          style={{
            height: s(6),
            borderRadius: s(3),
            backgroundColor: palette.chip,
          }}
        >
          <View
            style={{
              width: `${percent}%`,
              height: '100%',
              borderRadius: s(3),
              backgroundColor: palette.accent,
            }}
          />
        </View>
        <View
          pointerEvents="none"
          style={{
            position: 'absolute',
            left: `${percent}%`,
            marginLeft: -s(9),
            width: s(18),
            height: s(18),
            borderRadius: s(9),
            borderWidth: s(2),
            borderColor: palette.accent,
            backgroundColor: '#fff',
          }}
        />
      </View>
    </View>
  )
}

export default forwardRef<TimeoutExitEditModalType, TimeoutExitEditModalProps>(
  ({ timeInfo }, ref) => {
    const panelRef = useRef<AnimatedSlideUpPanelType>(null)
    const { s, palette } = useSheetPalette()
    const t = useI18n()
    const { height: windowHeight } = useWindowSize()
    const sheetHeight = Math.floor((windowHeight || 844) * 0.75)
    const savedMinutes = useSettingValue('player.timeoutExit')
    const afterTrackSetting = useSettingValue('player.timeoutExitPlayed')

    const [minutes, setMinutes] = useState(() => {
      const parsed = Math.trunc(Number(savedMinutes))
      return Number.isFinite(parsed) && parsed > 0 ? clampMinutes(parsed) : 30
    })

    const { armed, playedRef } = useTimerArmed(timeInfo.active)

    const [paused, setPaused] = useState(false)

    useEffect(() => {
      if (!armed) setPaused(false)
    }, [armed])
    const startTimer = useCallback(
      (value: number) => {
        const target = clampMinutes(value)
        cancelTimeoutExit()
        startTimeoutExit(target * 60)
        updateSetting({ 'player.timeoutExit': String(target) })
        toast(t('timeout_exit_tip_on', { time: formatClock(target * 60) }))
      },
      [t]
    )

    const stopTimer = useCallback(() => {
      if (playedRef.current) cancelTimeoutExit()
      else stopTimeoutExit()
      toast(t('timeout_exit_tip_cancel'))
    }, [t])

    useImperativeHandle(ref, () => ({
      show() {
        panelRef.current?.setVisible(true)
      },
    }))

    const totalSeconds = useMemo(() => {
      const base = Math.trunc(Number(savedMinutes))
      const target = armed && Number.isFinite(base) && base > 0 ? base : minutes
      return Math.max(60, target * 60)
    }, [armed, savedMinutes, minutes])

    const pickPreset = useCallback(
      (value: number) => {
        setMinutes(value)
        if (armed) startTimer(value)
      },
      [armed, startTimer]
    )

    const dragMinutes = useCallback(
      (value: number) => {
        setMinutes(value)
        if (armed) startTimer(value)
      },
      [armed, startTimer]
    )

    return (
      <AnimatedSlideUpPanel ref={panelRef} height={sheetHeight} inline keepMounted>
        <SheetFrame
          title={t('timeout_exit_title')}
          onDragClose={() => panelRef.current?.setVisible(false)}
          fill
        >
          <ScrollView
            keyboardShouldPersistTaps="always"
            showsVerticalScrollIndicator={false}
            style={{ flex: 1 }}
            contentContainerStyle={{
              flexGrow: 1,
              justifyContent: 'space-between',
              paddingBottom: s(11),
            }}
          >
            <View
              style={{
                flexGrow: 1,
                minHeight: s(180),
                maxHeight: s(224),
                marginHorizontal: s(14),
                borderRadius: s(16),
                backgroundColor: palette.card,
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <TimerRing totalSeconds={totalSeconds} />
            </View>

            <View
              style={{
                marginHorizontal: s(14),
                marginTop: s(10),
                borderRadius: s(16),
                backgroundColor: palette.card,
                paddingHorizontal: s(12),
                paddingTop: s(12),
                paddingBottom: s(10),
              }}
            >
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: s(8) }}>
                {PRESETS.map((value) => {
                  const active = minutes === value
                  return (
                    <Pressable
                      key={value}
                      onPress={() => {
                        pickPreset(value)
                      }}
                      accessibilityRole="button"
                      accessibilityState={{ selected: active }}
                      style={{
                        width: '31%',
                        flexGrow: 1,
                        height: s(44),
                        borderRadius: s(12),
                        alignItems: 'center',
                        justifyContent: 'center',
                        backgroundColor: active ? palette.accent : palette.chip,
                      }}
                    >
                      <Text
                        size={13}
                        color={active ? palette.accentFg : palette.fg}
                        numberOfLines={1}
                        style={{ fontWeight: active ? '600' : '400' }}
                      >
                        {labelOf(value)}
                      </Text>
                    </Pressable>
                  )
                })}
              </View>

              <Timeline minutes={minutes} onChange={dragMinutes} />
            </View>

            <View
              style={{
                marginHorizontal: s(14),
                marginTop: s(10),
                borderRadius: s(16),
                backgroundColor: palette.card,
                padding: s(4),
              }}
            >
              <View style={{ flexDirection: 'row', gap: s(3) }}>
                {[false, true].map((afterTrack) => {
                  const active = afterTrackSetting === afterTrack
                  return (
                    <Pressable
                      key={String(afterTrack)}
                      onPress={() => {
                        updateSetting({ 'player.timeoutExitPlayed': afterTrack })
                      }}
                      accessibilityRole="radio"
                      accessibilityState={{ checked: active }}
                      style={{
                        flex: 1,
                        height: s(38),
                        borderRadius: s(9),
                        alignItems: 'center',
                        justifyContent: 'center',
                        backgroundColor: active ? palette.accent : 'transparent',
                      }}
                    >
                      <Text
                        size={13}
                        color={active ? palette.accentFg : palette.fg2}
                        numberOfLines={1}
                        style={{ fontWeight: active ? '600' : '400' }}
                      >
                        {afterTrack ? '播完本曲' : '倒计时'}
                      </Text>
                    </Pressable>
                  )
                })}
              </View>
            </View>
          </ScrollView>
          <View
            style={{
              flexDirection: 'row',
              gap: s(10),
              marginHorizontal: s(14),
              marginTop: s(10),
              marginBottom: s(12),
            }}
          >
            <Pressable
              onPress={() => {
                if (!armed) {
                  startTimer(minutes)
                  return
                }
                if (paused) {
                  resumeTimeoutExit()
                  setPaused(false)
                  return
                }
                pauseTimeoutExit()
                setPaused(true)
              }}
              accessibilityRole="button"
              style={({ pressed }) => ({
                flex: 1.7,
                height: s(48),
                borderRadius: s(14),
                alignItems: 'center',
                justifyContent: 'center',
                backgroundColor: palette.accent,
                opacity: pressed ? 0.88 : 1,
              })}
            >
              <Text size={16} color={palette.accentFg} style={{ fontWeight: '600' }}>
                {!armed ? '开始计时' : paused ? '继续计时' : '暂停计时'}
              </Text>
            </Pressable>
            <Pressable
              onPress={() => {
                stopTimeoutExit()
                setPaused(false)
                toast(t('timeout_exit_tip_cancel'))
              }}
              accessibilityRole="button"
              style={({ pressed }) => ({
                flex: 1,
                height: s(48),
                borderRadius: s(14),
                alignItems: 'center',
                justifyContent: 'center',
                backgroundColor: palette.chip,
                opacity: pressed ? 0.7 : 1,
              })}
            >
              <Text size={15} color={palette.fg2} style={{ fontWeight: '500' }}>
                重置
              </Text>
            </Pressable>
          </View>
        </SheetFrame>
      </AnimatedSlideUpPanel>
    )
  }
)
