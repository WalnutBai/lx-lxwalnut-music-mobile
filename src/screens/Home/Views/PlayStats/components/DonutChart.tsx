import { memo, useMemo, useState, type ReactNode } from 'react'
import { Pressable, View } from 'react-native'
import Svg, { Circle, G } from 'react-native-svg'

import Text from '@/components/common/Text'
import { useI18n } from '@/lang'
import { EmptyTip } from './Card'
import { percentOf } from './format'
import { CHART_COLORS, useStatsTokens } from './tokens'

export { CHART_COLORS }

export interface DonutSegment {
  key: string
  label: string
  value: number
  color: string
}

interface Props {
  segments: DonutSegment[]
  size?: number
  strokeWidth?: number
  centerTitle: string
  centerSubtitle?: string
  formatValue?: (seg: DonutSegment, pct: number) => ReactNode
  emptyText?: string
}

const DonutChart = memo(
  ({
    segments,
    size = 132,
    strokeWidth = 18,
    centerTitle,
    centerSubtitle,
    formatValue,
    emptyText,
  }: Props) => {
    const { s, c } = useStatsTokens()
    const t = useI18n()
    const [picked, setPicked] = useState<string | null>(null)

    const px = s(size)
    const sw = s(strokeWidth)
    const radius = (px - sw) / 2
    const circumference = 2 * Math.PI * radius
    const total = useMemo(() => segments.reduce((sum, item) => sum + item.value, 0), [segments])

    const arcs = useMemo(() => {
      let offset = 0
      return segments
        .filter((seg) => seg.value > 0)
        .map((seg) => {
          const ratio = total > 0 ? seg.value / total : 0
          const length = Math.max(circumference * ratio - 2, 0.5)
          const arc = {
            ...seg,
            pct: percentOf(seg.value, total),
            dasharray: `${length} ${circumference - length}`,
            dashoffset: -offset,
          }
          offset += circumference * ratio
          return arc
        })
    }, [segments, total, circumference])

    if (!total) return <EmptyTip text={emptyText ?? t('play_stats_no_data')} />

    const active = arcs.find((arc) => arc.key === picked)

    return (
      <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: s(12) }}>
        <View style={{ width: px, height: px }}>
          <Svg width={px} height={px} viewBox={`0 0 ${px} ${px}`}>
            <G rotation={-90} origin={`${px / 2}, ${px / 2}`}>
              <Circle cx={px / 2} cy={px / 2} r={radius} stroke={c.idle} strokeWidth={sw} fill="none" />
              {arcs.map((arc) => {
                const on = picked === arc.key
                return (
                  <Circle
                    key={arc.key}
                    cx={px / 2}
                    cy={px / 2}
                    r={radius}
                    stroke={arc.color}
                    strokeWidth={on ? sw + s(4) : sw}
                    fill="none"
                    opacity={picked && !on ? 0.35 : 1}
                    strokeDasharray={arc.dasharray}
                    strokeDashoffset={arc.dashoffset}
                    onPress={() => {
                      setPicked((prev) => (prev === arc.key ? null : arc.key))
                    }}
                  />
                )
              })}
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
            <Text size={18} color={c.fg} style={{ fontWeight: '700', fontVariant: ['tabular-nums'] }}>
              {active ? `${active.pct}%` : centerTitle}
            </Text>
            {active || centerSubtitle ? (
              <Text
                size={11.5}
                color={c.fg3}
                numberOfLines={1}
                style={{ marginTop: s(2), maxWidth: s(92) }}
              >
                {active ? active.label : centerSubtitle}
              </Text>
            ) : null}
          </View>
        </View>

        <View style={{ flex: 1, minWidth: 0, paddingLeft: s(14) }}>
          {arcs.map((arc) => {
            const on = picked === arc.key
            return (
              <Pressable
                key={arc.key}
                accessibilityRole="button"
                accessibilityState={{ selected: on }}
                onPress={() => {
                  setPicked((prev) => (prev === arc.key ? null : arc.key))
                }}
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: s(7),
                  height: s(24),
                  paddingHorizontal: s(5),
                  borderRadius: s(7),
                  backgroundColor: on ? c.press : 'transparent',
                  opacity: picked && !on ? 0.45 : 1,
                }}
              >
                <View
                  style={{ width: s(8), height: s(8), borderRadius: s(4), backgroundColor: arc.color }}
                />
                <Text
                  size={12.5}
                  color={on ? c.fg : c.fg2}
                  numberOfLines={1}
                  style={{ flexGrow: 1, flexShrink: 1, flexBasis: 0 }}
                >
                  {arc.label}
                </Text>
                <View style={{ flexShrink: 0, marginLeft: s(6) }}>
                  {formatValue ? (
                    formatValue(arc, arc.pct)
                  ) : (
                    <Text size={12.5} color={c.fg2} style={{ fontVariant: ['tabular-nums'] }}>
                      {String(arc.value)}
                    </Text>
                  )}
                </View>
              </Pressable>
            )
          })}
        </View>
      </View>
    )
  }
)

export default DonutChart
