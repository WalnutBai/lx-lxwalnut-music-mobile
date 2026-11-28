import { memo } from 'react'
import { TouchableOpacity, View } from 'react-native'
import Text from '@/components/common/Text'
import { useTheme } from '@/store/theme/hook'
import { createStyle } from '@/utils/tools'
import type { HeatmapDay } from '@/utils/playStatsAggregation'

const LEVEL_OPACITY = [0, 0.25, 0.45, 0.7, 1]

interface CellProps {
  day: HeatmapDay | null
  size: number
  onPress?: (day: HeatmapDay) => void
  selected?: boolean
  showLabel?: boolean
}

export const HeatCell = memo(({ day, size, onPress, selected, showLabel }: CellProps) => {
  const theme = useTheme()
  if (!day) return <View style={{ width: size, height: size, margin: 2 }} />

  const active = day.level > 0
  const base = {
    width: size,
    height: size,
    margin: 2,
    borderRadius: Math.max(3, Math.round(size * 0.22)),
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
    backgroundColor: active ? theme['c-primary'] : theme['c-border-background'],
    opacity: active ? LEVEL_OPACITY[day.level] : day.future ? 0.3 : 1,
    borderWidth: selected ? 1.5 : 0,
    borderColor: selected ? theme['c-primary-font-active'] : 'transparent',
  }

  const content = showLabel ? (
    <Text
      size={11}
      color={active ? theme['c-primary-font-active'] : theme['c-font-label']}
      style={styles.cellLabel}
    >
      {new Date(day.ts).getDate()}
    </Text>
  ) : null

  if (!onPress) return <View style={base}>{content}</View>
  return (
    <TouchableOpacity
      activeOpacity={0.6}
      style={base}
      onPress={() => {
        onPress(day)
      }}
    >
      {content}
    </TouchableOpacity>
  )
})

interface HeatmapProps {
  weeks: HeatmapDay[][]
  cellSize?: number
  lessText: string
  moreText: string
  weekLabels: string[]
  onPressDay?: (day: HeatmapDay) => void
}

export default memo(
  ({ weeks, cellSize = 16, lessText, moreText, weekLabels, onPressDay }: HeatmapProps) => {
    const theme = useTheme()
    return (
      <View style={styles.container}>
        <View style={styles.gridRow}>
          <View style={styles.weekLabelCol}>
            {weekLabels.map((label, index) => (
              <View key={index} style={{ height: cellSize + 4, justifyContent: 'center' }}>
                {index % 2 === 0 ? (
                  <Text size={10} color={theme['c-font-label']}>
                    {label}
                  </Text>
                ) : null}
              </View>
            ))}
          </View>
          <View style={styles.weeksRow}>
            {weeks.map((week, wi) => (
              <View key={wi}>
                {week.map((day) => (
                  <HeatCell key={day.ts} day={day} size={cellSize} onPress={onPressDay} />
                ))}
              </View>
            ))}
          </View>
        </View>
        <View style={styles.legend}>
          <Text size={11} color={theme['c-font-label']}>
            {lessText}
          </Text>
          {[0, 1, 2, 3, 4].map((level) => (
            <View
              key={level}
              style={{
                width: 11,
                height: 11,
                marginHorizontal: 2,
                borderRadius: 3,
                backgroundColor: level > 0 ? theme['c-primary'] : theme['c-border-background'],
                opacity: level > 0 ? LEVEL_OPACITY[level] : 1,
              }}
            />
          ))}
          <Text size={11} color={theme['c-font-label']}>
            {moreText}
          </Text>
        </View>
      </View>
    )
  }
)

const styles = createStyle({
  container: {
    marginTop: 10,
  },
  gridRow: {
    flexDirection: 'row',
  },
  weekLabelCol: {
    marginRight: 4,
    paddingTop: 0,
  },
  weeksRow: {
    flexDirection: 'row',
    flex: 1,
    justifyContent: 'space-between',
  },
  legend: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    marginTop: 8,
  },
  cellLabel: {
    lineHeight: 13,
  },
})
