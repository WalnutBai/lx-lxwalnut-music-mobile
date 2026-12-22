import { Pressable, View, type StyleProp, type ViewStyle } from 'react-native'

import Text from '@/components/common/Text'
import { STATS, useStatsTokens } from './tokens'

export interface SegmentedItem<K extends string> {
  key: K
  label: string
}

interface Props<K extends string> {
  items: readonly SegmentedItem<K>[]
  value: K
  onChange: (key: K) => void
  tone?: 'accent' | 'neutral'
  compact?: boolean
  fill?: boolean
  style?: StyleProp<ViewStyle>
}

const Segmented = <K extends string>({
  items,
  value,
  onChange,
  tone = 'accent',
  compact = false,
  fill = false,
  style,
}: Props<K>) => {
  const { s, c } = useStatsTokens()

  return (
    <View
      accessibilityRole="tablist"
      style={[
        {
          flexDirection: 'row',
          alignSelf: fill ? 'stretch' : 'flex-start',
          padding: s(2),
          borderRadius: s(compact ? 8 : 9),
          backgroundColor: c.track,
          gap: s(2),
        },
        style,
      ]}
    >
      {items.map((item) => {
        const active = item.key === value
        return (
          <Pressable
            key={item.key}
            accessibilityRole="tab"
            accessibilityState={{ selected: active }}
            onPress={() => {
              if (!active) onChange(item.key)
            }}
            style={[
              {
                height: s(compact ? STATS.segCompactH : STATS.segH - 4),
                justifyContent: 'center',
                paddingHorizontal: s(compact ? 9 : 13),
                borderRadius: s(compact ? 6 : 7),
                backgroundColor: active
                  ? tone === 'accent'
                    ? c.accentSoft
                    : c.knob
                  : 'transparent',
              },
              fill ? { flex: 1, paddingHorizontal: 0, alignItems: 'center' } : null,
            ]}
          >
            <Text
              size={compact ? 11 : 12.5}
              color={active ? (tone === 'accent' ? c.accentFg : c.fg) : c.fg3}
              numberOfLines={1}
              style={{ fontWeight: active ? '600' : '400' }}
            >
              {item.label}
            </Text>
          </Pressable>
        )
      })}
    </View>
  )
}

export default Segmented
