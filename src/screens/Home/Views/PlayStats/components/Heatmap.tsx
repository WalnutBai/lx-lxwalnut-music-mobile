import { memo } from 'react'
import { Pressable, View } from 'react-native'

import Text from '@/components/common/Text'
import { useI18n } from '@/lang'
import type { HeatmapDay } from '@/utils/playStatsAggregation'
import { hexAlpha } from './format'
import { HEAT_ALPHA, WEEK_LABELS, useStatsTokens } from './tokens'

interface CellProps {
  day: HeatmapDay | null
  size: number
  showLabel?: boolean
  selected?: boolean
  today?: boolean
  onPress?: (day: HeatmapDay) => void
}

export const HeatCell = memo(({ day, size, showLabel, selected, today, onPress }: CellProps) => {
  const { s, c } = useStatsTokens()

  if (!day) return <View style={{ width: s(size), height: s(size) }} />

  const level = day.level
  const background = day.future
    ? c.idle
    : level > 0
      ? hexAlpha(c.accent, HEAT_ALPHA[level])
      : c.idle

  const cell = (
    <View
      style={{
        width: s(size),
        height: s(size),
        borderRadius: s(size >= 30 ? 7 : Math.max(3, Math.round(size * 0.22))),
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: background,
        opacity: day.future ? 0.3 : 1,
        borderWidth: selected ? s(1.5) : 0,
        borderColor: selected ? c.ring : 'transparent',
      }}
    >
      {showLabel ? (
        <Text size={11.5} color={level > 0 && !day.future ? c.fg : c.fg3}>
          {new Date(day.ts).getDate()}
        </Text>
      ) : null}
      {today ? (
        <View
          style={{
            position: 'absolute',
            bottom: s(4),
            width: s(3),
            height: s(3),
            borderRadius: s(2),
            backgroundColor: c.fg2,
          }}
        />
      ) : null}
    </View>
  )

  if (!onPress) return cell
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${day.dateKey} ${day.count}`}
      onPress={() => {
        onPress(day)
      }}
    >
      {cell}
    </Pressable>
  )
})

export const HeatLegend = memo(({ lessText, moreText }: { lessText?: string; moreText?: string }) => {
  const { s, c } = useStatsTokens()
  const t = useI18n()
  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'flex-end',
        marginTop: s(10),
        gap: s(3),
      }}
    >
      <Text size={11.5} color={c.fg3} style={{ marginRight: s(2) }}>
        {lessText ?? t('play_stats_heatmap_less')}
      </Text>
      {[0, 1, 2, 3, 4].map((level) => (
        <View
          key={level}
          style={{
            width: s(11),
            height: s(11),
            marginHorizontal: s(1),
            borderRadius: s(3),
            backgroundColor: level > 0 ? hexAlpha(c.accent, HEAT_ALPHA[level]) : c.idle,
          }}
        />
      ))}
      <Text size={11.5} color={c.fg3} style={{ marginLeft: s(2) }}>
        {moreText ?? t('play_stats_heatmap_more')}
      </Text>
    </View>
  )
})

interface HeatmapProps {
  weeks: HeatmapDay[][]
  cellSize?: number
  gap?: number
  weekLabels?: string[]
  lessText?: string
  moreText?: string
  selectedTs?: number | null
  todayStart?: number
  onPressDay?: (day: HeatmapDay) => void
}

const Heatmap = memo(
  ({
    weeks,
    cellSize = 32,
    gap = 6,
    weekLabels = WEEK_LABELS,
    lessText,
    moreText,
    selectedTs,
    todayStart,
    onPressDay,
  }: HeatmapProps) => {
    const { s, c } = useStatsTokens()

    return (
      <View style={{ marginTop: s(14) }}>
        <View style={{ flexDirection: 'row', justifyContent: 'center', gap: s(7) }}>
          <View style={{ gap: s(gap) }}>
            {weekLabels.map((label, index) => (
              <View key={label} style={{ height: s(cellSize), justifyContent: 'center' }}>
                <Text size={10.5} color={c.fg3} numberOfLines={1}>
                  {index % 2 === 0 ? label : ''}
                </Text>
              </View>
            ))}
          </View>
          <View style={{ flexDirection: 'row', gap: s(gap) }}>
            {weeks.map((week, weekIndex) => (
              <View key={weekIndex} style={{ gap: s(gap) }}>
                {week.map((day) => (
                  <HeatCell
                    key={day.ts}
                    day={day}
                    size={cellSize}
                    selected={selectedTs === day.ts}
                    today={todayStart === day.ts}
                    onPress={onPressDay}
                  />
                ))}
              </View>
            ))}
          </View>
        </View>
        <HeatLegend lessText={lessText} moreText={moreText} />
      </View>
    )
  }
)

export default Heatmap
