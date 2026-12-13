import { memo } from 'react'
import { Pressable, View } from 'react-native'
import Text from '@/components/common/Text'
import { useAk } from '@/screens/Home/Views/Setting/prts/useAk'
import { adjustColorOpacity } from '@/screens/PlayDetail/components/SettingPopup/cardColor'
import type { HeatmapDay } from '@/utils/playStatsAggregation'
import { MONO } from './AkBits'
const LEVEL_ALPHA = [0, 18, 38, 58, 100]
const BAND_WEEKS = 26

interface Props {
  weeks: HeatmapDay[][]
  lessText: string
  moreText: string
  weekLabels: string[]
  cell?: number
  onPressDay?: (day: HeatmapDay) => void
}

const chunk = (weeks: HeatmapDay[][], size: number): HeatmapDay[][][] => {
  const bands: HeatmapDay[][][] = []
  for (let i = 0; i < weeks.length; i += size) bands.push(weeks.slice(i, i + size))
  return bands
}

export default memo(({ weeks, lessText, moreText, weekLabels, cell = 10, onPressDay }: Props) => {
  const { ak, s } = useAk()
  const size = s(cell)
  const gap = s(1)
  const bands = chunk(weeks, BAND_WEEKS)

  const levelColor = (level: number): string =>
    level <= 0 ? ak.borderSubtle : adjustColorOpacity(ak.accent, LEVEL_ALPHA[level])

  return (
    <View>
      <View style={{ flexDirection: 'row' }}>
        <View style={{ marginRight: s(6) }}>
          {weekLabels.map((label, index) => (
            <View key={index} style={{ height: size + gap, justifyContent: 'center' }}>
              {index % 2 === 0 ? (
                <Text
                  size={7}
                  color={ak.fgSubtle}
                  numberOfLines={1}
                  style={{ fontFamily: MONO, letterSpacing: s(7) * 0.06 }}
                >
                  {label}
                </Text>
              ) : null}
            </View>
          ))}
        </View>

        <View style={{ flex: 1 }}>
          {bands.map((band, bandIndex) => (
            <View
              key={bandIndex}
              style={{
                flexDirection: 'row',
                marginBottom: bandIndex === bands.length - 1 ? 0 : s(3),
              }}
            >
              {band.map((week) => (
                <View key={week[0]?.ts ?? bandIndex} style={{ marginRight: gap }}>
                  {week.map((day) => {
                    const cellStyle = {
                      width: size,
                      height: size,
                      marginBottom: gap,
                      backgroundColor: levelColor(day.level),
                      opacity: day.future ? 0.35 : 1,
                    }
                    return onPressDay ? (
                      <Pressable
                        key={day.ts}
                        onPress={() => {
                          onPressDay(day)
                        }}
                        style={cellStyle}
                      />
                    ) : (
                      <View key={day.ts} style={cellStyle} />
                    )
                  })}
                </View>
              ))}
            </View>
          ))}
        </View>
      </View>

      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'flex-end',
          marginTop: s(6),
        }}
      >
        <Text size={8} color={ak.fgSubtle} numberOfLines={1}>
          {lessText}
        </Text>
        {[0, 1, 2, 3, 4].map((level) => (
          <View
            key={level}
            style={{
              width: s(10),
              height: s(10),
              marginHorizontal: s(1.5),
              backgroundColor: levelColor(level),
            }}
          />
        ))}
        <Text size={8} color={ak.fgSubtle} numberOfLines={1}>
          {moreText}
        </Text>
      </View>
    </View>
  )
})
