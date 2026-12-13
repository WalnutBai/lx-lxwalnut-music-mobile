import { memo } from 'react'
import { View } from 'react-native'
import Svg, { Circle, G } from 'react-native-svg'
import Text from '@/components/common/Text'
import { useAk } from '@/screens/Home/Views/Setting/prts/useAk'
import { adjustColorOpacity } from '@/screens/PlayDetail/components/SettingPopup/cardColor'
import { Latin, Mono } from './AkBits'

export interface DonutSegment {
  key: string
  label: string
  value: number
  color?: string
}

const LEVELS = [100, 82, 64, 46, 30, 18, 12]

interface Props {
  segments: DonutSegment[]
  size?: number
  strokeWidth?: number
  centerTitle: string
  centerSubtitle?: string
  formatValue?: (seg: DonutSegment) => string
}

export default memo(
  ({ segments, size = 108, strokeWidth = 14, centerTitle, centerSubtitle, formatValue }: Props) => {
    const { ak, s } = useAk()
    const radius = (size - strokeWidth) / 2
    const circumference = 2 * Math.PI * radius
    const total = segments.reduce((sum, item) => sum + item.value, 0)

    const tint = (index: number): string =>
      segments[index].color ?? adjustColorOpacity(ak.accent, LEVELS[index % LEVELS.length])

    let offset = 0
    const arcs = segments
      .filter((seg) => seg.value > 0)
      .map((seg) => {
        const ratio = total > 0 ? seg.value / total : 0
        const gap = circumference * 0.006
        const length = Math.max(circumference * ratio - gap, 0)
        const arc = {
          key: seg.key,
          color: tint(segments.indexOf(seg)),
          dasharray: `${length} ${circumference - length}`,
          dashoffset: -offset,
        }
        offset += circumference * ratio
        return arc
      })

    return (
      <View style={{ flexDirection: 'row', alignItems: 'center' }}>
        <View style={{ width: s(size), height: s(size) }}>
          <Svg width={s(size)} height={s(size)} viewBox={`0 0 ${size} ${size}`}>
            <G rotation={-90} origin={`${size / 2}, ${size / 2}`}>
              <Circle
                cx={size / 2}
                cy={size / 2}
                r={radius}
                stroke={ak.borderSubtle}
                strokeWidth={strokeWidth}
                fill="none"
              />
              {arcs.map((arc) => (
                <Circle
                  key={arc.key}
                  cx={size / 2}
                  cy={size / 2}
                  r={radius}
                  stroke={arc.color}
                  strokeWidth={strokeWidth}
                  fill="none"
                  strokeDasharray={arc.dasharray}
                  strokeDashoffset={arc.dashoffset}
                />
              ))}
            </G>
          </Svg>
          <View
            pointerEvents="none"
            style={{
              position: 'absolute',
              top: 0,
              left: 0,
              right: 0,
              bottom: 0,
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <Mono size={18} weight="800" color={ak.accent} style={{ letterSpacing: s(18) * -0.02 }}>
              {centerTitle}
            </Mono>
            {centerSubtitle ? (
              <Latin size={8} style={{ marginTop: s(2) }}>
                {centerSubtitle}
              </Latin>
            ) : null}
          </View>
        </View>

        <View style={{ flex: 1, marginLeft: s(11) }}>
          {segments.map((seg, index) => (
            <View
              key={seg.key}
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                paddingVertical: s(2.5),
                borderBottomWidth: index === segments.length - 1 ? 0 : 0,
              }}
            >
              <View style={{ width: s(7), height: s(7), backgroundColor: tint(index) }} />
              <Text
                size={10}
                color={ak.fgMuted}
                numberOfLines={1}
                style={{ flexShrink: 1, marginLeft: s(6) }}
              >
                {seg.label}
              </Text>
              <View style={{ flex: 1 }} />
              <Mono size={10} weight="600" color={ak.fg}>
                {formatValue ? formatValue(seg) : String(seg.value)}
              </Mono>
            </View>
          ))}
        </View>
      </View>
    )
  }
)
