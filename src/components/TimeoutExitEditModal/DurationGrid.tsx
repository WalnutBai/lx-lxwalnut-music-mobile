import { useEffect, useMemo, useState } from 'react'
import { Pressable, View } from 'react-native'
import Text from '@/components/common/Text'
import AkSlider from '@/components/common/AkSlider'
import { useAk } from '@/screens/Home/Views/Setting/prts/useAk'

export const PRESETS = [15, 30, 45, 60, 90, 120]
export const MAX_MINUTES = 1440
const MAX_OFFSET = MAX_MINUTES - 1

const HOUR_MARKS = [60, 180, 360, 540, 720, 1080, 1440]

const percentOf = (minute: number) =>
  ((Math.min(MAX_MINUTES, Math.max(1, minute)) - 1) / MAX_OFFSET) * 100

const hourText = (minute: number) => `${Math.round(minute / 60)}h`

const buildTicks = () => {
  const list: { minute: number; major: boolean }[] = []
  for (let hour = 60; hour <= MAX_MINUTES; hour += 60) {
    for (let step = 15; step < 60; step += 15) {
      const minute = hour - 60 + step
      if (minute > 1) list.push({ minute, major: false })
    }
    list.push({ minute: hour, major: true })
  }
  return list
}

interface Props {
  minutes: number
  custom: boolean
  onPick: (minutes: number) => void
  onCustomMinutes: (value: number) => void
}

export default ({ minutes, custom, onPick, onCustomMinutes }: Props) => {
  const { ak, s } = useAk()
  const ticks = useMemo(buildTicks, [])
  const [draft, setDraft] = useState(minutes)
  const [sliding, setSliding] = useState(false)
  const shown = sliding ? draft : minutes

  useEffect(() => {
    if (sliding) return
    setDraft(minutes)
  }, [minutes, sliding])

  const hours = Math.floor(shown / 60)
  const restMinutes = shown % 60
  const timeText =
    hours > 0 ? `${hours}h ${String(restMinutes).padStart(2, '0')}m` : `${restMinutes}m`

  return (
    <View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between' }}>
        {PRESETS.map((preset) => {
          const active = !custom && minutes === preset
          return (
            <Pressable
              key={preset}
              onPress={() => onPick(preset)}
              accessibilityRole="radio"
              accessibilityState={{ checked: active }}
              accessibilityLabel={`${preset} 分钟`}
              style={{
                width: '32%',
                height: s(56),
                marginBottom: s(8),
                borderWidth: 1,
                borderColor: active ? ak.accent : ak.borderSubtle,
                backgroundColor: active ? ak.accent : 'transparent',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              {active ? (
                <View
                  pointerEvents="none"
                  style={{
                    position: 'absolute',
                    left: 0,
                    top: 0,
                    borderTopWidth: s(9),
                    borderRightWidth: s(9),
                    borderTopColor: ak.accentFg,
                    borderRightColor: 'transparent',
                    opacity: 0.55,
                  }}
                />
              ) : null}
              <Text
                size={17}
                style={{
                  color: active ? ak.accentFg : ak.fg,
                  fontWeight: '800',
                  fontFamily: 'monospace',
                  letterSpacing: s(0.5),
                }}
              >
                {preset}
              </Text>
              <Text
                size={7}
                style={{
                  marginTop: s(4),
                  letterSpacing: s(1.6),
                  textTransform: 'uppercase',
                  color: active ? ak.accentFg : ak.fgSubtle,
                  opacity: active ? 0.65 : 1,
                }}
              >
                min
              </Text>
            </Pressable>
          )
        })}
      </View>

      <View
        style={{
          marginTop: s(4),
          paddingTop: s(9),
          paddingBottom: s(6),
          paddingLeft: s(10),
          paddingRight: s(10),
          borderWidth: 1,
          borderLeftWidth: 2,
          borderColor: ak.borderSubtle,
          borderLeftColor: custom ? ak.accent : ak.borderSubtle,
        }}
      >
        <View style={{ flexDirection: 'row', alignItems: 'baseline' }}>
          <Text size={11.5} style={{ color: ak.fg, fontWeight: '700', letterSpacing: s(0.6) }}>
            自定义
          </Text>
          <Text
            size={8}
            style={{
              marginLeft: s(7),
              color: ak.fgSubtle,
              letterSpacing: s(1.4),
              textTransform: 'uppercase',
            }}
          >
            minutes
          </Text>
          <Text
            size={13}
            style={{
              marginLeft: 'auto',
              color: ak.accent,
              fontWeight: '800',
              fontFamily: 'monospace',
            }}
          >
            {timeText}
          </Text>
          <Text
            size={8}
            style={{
              marginLeft: s(6),
              color: ak.fgSubtle,
              letterSpacing: s(1.2),
              textTransform: 'uppercase',
            }}
          >
            {shown} min
          </Text>
        </View>

        <View style={{ marginTop: s(2) }}>
          <AkSlider
            value={shown}
            minimumValue={1}
            maximumValue={MAX_MINUTES}
            step={1}
            onSlidingStart={() => {
              setSliding(true)
            }}
            onValueChange={(value) => {
              setDraft(Math.round(value))
            }}
            onSlidingComplete={(value) => {
              setSliding(false)
              onCustomMinutes(Math.round(value))
            }}
          />
        </View>

        <View style={{ position: 'relative', height: s(10) }}>
          {ticks.map((tick) => (
            <View
              key={tick.minute}
              style={{
                position: 'absolute',
                left: `${percentOf(tick.minute)}%`,
                bottom: 0,
                width: 1,
                height: tick.major ? s(8) : s(3),
                backgroundColor: tick.major ? ak.borderStrong : ak.border,
              }}
            />
          ))}
        </View>

        <View style={{ position: 'relative', height: s(12), marginTop: s(2) }}>
          {HOUR_MARKS.map((minute, index) => (
            <Text
              key={minute}
              size={7}
              style={{
                position: 'absolute',
                left: `${percentOf(minute)}%`,
                marginLeft: index === HOUR_MARKS.length - 1 ? -s(18) : -s(6),
                letterSpacing: s(0.6),
                color: ak.fgSubtle,
              }}
            >
              {hourText(minute)}
            </Text>
          ))}
        </View>
      </View>
    </View>
  )
}
