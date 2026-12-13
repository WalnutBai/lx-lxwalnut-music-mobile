import { memo, useState } from 'react'
import { Pressable, StyleSheet, View } from 'react-native'
import Text from '@/components/common/Text'
import { useAk } from '../../../prts/useAk'

const GAP = 6
const CHIP_H = 38
const DEFAULT_COLUMNS = 5

interface Props {
  presets: { label: string; nativeIndex: number }[]
  selected: number
  columns?: number
  chipHeight?: number
  onSelect: (nativeIndex: number) => void
}

export default memo(
  ({ presets, selected, columns = DEFAULT_COLUMNS, chipHeight = CHIP_H, onSelect }: Props) => {
    const { ak, s } = useAk()
    const [rowWidth, setRowWidth] = useState(0)
    const gap = s(GAP)
    const cellWidth = rowWidth > 0 ? Math.floor((rowWidth - gap * (columns - 1)) / columns) : 0

    return (
      <View
        onLayout={(e) => {
          setRowWidth(e.nativeEvent.layout.width)
        }}
        style={{ flexDirection: 'row', flexWrap: 'wrap', gap }}
        accessibilityRole="radiogroup"
      >
        {presets.map((item) => {
          const active = item.nativeIndex === selected
          return (
            <Pressable
              key={item.nativeIndex}
              onPress={() => {
                onSelect(item.nativeIndex)
              }}
              accessibilityRole="radio"
              accessibilityState={{ checked: active }}
              accessibilityLabel={item.label}
              style={({ pressed }) => ({
                width: cellWidth > 0 ? cellWidth : `${Math.floor(100 / columns)}%`,
                height: s(chipHeight),
                alignItems: 'center',
                justifyContent: 'center',
                borderWidth: StyleSheet.hairlineWidth,
                borderColor: active ? ak.accent : ak.border,
                backgroundColor: active ? ak.accent : pressed ? ak.surface2 : 'transparent',
              })}
            >
              {active ? (
                <View
                  pointerEvents="none"
                  style={{
                    position: 'absolute',
                    left: 0,
                    top: 0,
                    width: 0,
                    height: 0,
                    borderStyle: 'solid',
                    borderTopWidth: s(8),
                    borderRightWidth: s(8),
                    borderTopColor: ak.accentFg,
                    borderRightColor: 'transparent',
                    opacity: 0.45,
                  }}
                />
              ) : null}
              <Text
                size={12}
                color={active ? ak.accentFg : ak.fgSecondary}
                numberOfLines={1}
                style={{ fontWeight: active ? '700' : '400' }}
              >
                {item.label}
              </Text>
            </Pressable>
          )
        })}
      </View>
    )
  }
)
