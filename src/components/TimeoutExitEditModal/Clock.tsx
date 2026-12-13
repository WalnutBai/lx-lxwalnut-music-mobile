import { View } from 'react-native'
import Text from '@/components/common/Text'
import { useAk } from '@/screens/Home/Views/Setting/prts/useAk'

interface Props {
  time: number
  active: boolean
  isPlayedStop: boolean
  minutes: number
}

const pad = (n: number) => String(n).padStart(2, '0')

export const formatClock = (sec: number) => {
  const total = Math.max(0, Math.trunc(sec))
  const h = Math.floor(total / 3600)
  const m = Math.floor((total % 3600) / 60)
  const s = total % 60
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`
}

const clockText = (timestamp: number) => {
  const date = new Date(timestamp * 1000)
  return `${pad(date.getHours())}:${pad(date.getMinutes())}`
}

export default ({ time, active, isPlayedStop, minutes }: Props) => {
  const { ak, s } = useAk()
  const corner = s(10)
  const end = active ? Date.now() / 1000 + time : null
  const start = end == null ? null : end - minutes * 60

  return (
    <View
      accessible
      accessibilityLabel={
        active && start != null && end != null
          ? `剩余 ${formatClock(time)}，${clockText(start)} 到 ${clockText(end)}`
          : '定时未开启'
      }
      style={{
        marginTop: s(12),
        height: s(172),
        borderWidth: 1,
        borderColor: ak.borderSubtle,
        backgroundColor: ak.borderSubtle,
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      <View
        style={{
          position: 'absolute',
          left: -1,
          top: -1,
          width: corner,
          height: corner,
          borderLeftWidth: 1,
          borderTopWidth: 1,
          borderColor: ak.accent,
        }}
      />
      <View
        style={{
          position: 'absolute',
          right: -1,
          bottom: -1,
          width: corner,
          height: corner,
          borderRightWidth: 1,
          borderBottomWidth: 1,
          borderColor: ak.accent,
        }}
      />
      <View
        style={{
          position: 'absolute',
          left: 0,
          top: '36%',
          width: s(26),
          height: 1,
          backgroundColor: ak.border,
        }}
      />
      <View
        style={{
          position: 'absolute',
          right: 0,
          top: '36%',
          width: s(26),
          height: 1,
          backgroundColor: ak.border,
        }}
      />

      <Text
        size={42}
        style={{
          color: active ? ak.accent : ak.fgSubtle,
          opacity: active ? 1 : 0.3,
          fontWeight: '800',
          fontFamily: 'monospace',
          letterSpacing: s(2),
        }}
      >
        {active ? formatClock(time) : '--:--'}
      </Text>

      <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: s(9) }}>
        <Text
          size={9.5}
          style={{ color: ak.fgMuted, letterSpacing: s(1), fontFamily: 'monospace' }}
        >
          {start == null ? '--:--' : clockText(start)}
        </Text>
        <View
          style={{
            width: s(64),
            height: 1,
            marginLeft: s(9),
            marginRight: s(9),
            backgroundColor: ak.border,
          }}
        >
          <View
            style={{
              position: 'absolute',
              right: 0,
              top: -s(2),
              width: s(4),
              height: s(4),
              borderTopWidth: 1,
              borderRightWidth: 1,
              borderColor: ak.border,
              transform: [{ rotate: '45deg' }],
            }}
          />
        </View>
        <Text
          size={9.5}
          style={{ color: ak.fgMuted, letterSpacing: s(1), fontFamily: 'monospace' }}
        >
          {end == null ? '--:--' : clockText(end)}
        </Text>
      </View>

      <Text
        size={8}
        style={{
          marginTop: s(10),
          letterSpacing: s(2),
          textTransform: 'uppercase',
          color: ak.fgSubtle,
        }}
      >
        {isPlayedStop ? 'awaiting track end' : 'remaining'}
      </Text>

      <Text size={10} style={{ marginTop: s(6), color: ak.fgMuted, letterSpacing: s(0.4) }}>
        {!active
          ? '选择时长后开始计时'
          : isPlayedStop
            ? '到点后等当前歌曲结束再关闭'
            : `${minutes} 分钟后关闭应用`}
      </Text>
    </View>
  )
}
