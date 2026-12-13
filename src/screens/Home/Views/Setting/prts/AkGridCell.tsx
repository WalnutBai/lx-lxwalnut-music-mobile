import { memo, type ReactNode } from 'react'
import { Pressable, StyleSheet, View } from 'react-native'
import Text from '@/components/common/Text'
import { useAk } from './useAk'

const CELL_H = 48
const BAR_H = 16
const BOX_SIZE = 18
const BOX_DOT = 8

interface Props {
  label: string
  labelEn?: string
  active?: boolean
  odd?: boolean
  last?: boolean
  onPress?: () => void
  right?: ReactNode
}

export default memo(
  ({ label, labelEn, active = false, odd = false, last = false, onPress, right }: Props) => {
    const { ak, s } = useAk()

    return (
      <Pressable
        onPress={onPress}
        disabled={!onPress}
        accessibilityRole="radio"
        accessibilityState={{ checked: active, disabled: !onPress }}
        accessibilityLabel={label}
        style={({ pressed }) => [
          {
            width: '50%',
            height: s(CELL_H),
            flexDirection: 'row',
            alignItems: 'center',
            paddingLeft: s(12),
            paddingRight: s(10),
            borderRightWidth: odd ? 0 : StyleSheet.hairlineWidth,
            borderRightColor: ak.border,
            borderBottomWidth: last ? 0 : StyleSheet.hairlineWidth,
            borderBottomColor: ak.border,
            backgroundColor: pressed && onPress ? ak.accentSubtle : 'transparent',
          },
        ]}
      >
        <View
          style={{
            width: s(2),
            height: s(BAR_H),
            marginRight: s(9),
            backgroundColor: active ? ak.accent : ak.borderStrong,
          }}
        />
        <View style={{ flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'baseline' }}>
          <Text
            size={13}
            color={active ? ak.fg : ak.fgSecondary}
            numberOfLines={1}
            style={{ fontWeight: active ? '600' : '400', flexShrink: 1 }}
          >
            {label}
          </Text>
          {labelEn ? (
            <Text
              size={8.5}
              color={ak.fgSubtle}
              numberOfLines={1}
              style={{
                marginLeft: s(6),
                fontFamily: 'monospace',
                fontWeight: '700',
                letterSpacing: s(8.5) * 0.14,
                textTransform: 'uppercase',
                flexShrink: 0,
              }}
            >
              {labelEn}
            </Text>
          ) : null}
        </View>
        {right != null ? (
          right
        ) : (
          <View
            style={{
              width: s(BOX_SIZE),
              height: s(BOX_SIZE),
              marginLeft: s(8),
              borderWidth: StyleSheet.hairlineWidth,
              borderColor: active ? ak.accent : ak.borderStrong,
              backgroundColor: active ? ak.accent : 'transparent',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            {active ? (
              <View
                style={{
                  width: s(BOX_DOT),
                  height: s(BOX_DOT),
                  backgroundColor: ak.accentFg,
                }}
              />
            ) : null}
          </View>
        )}
      </Pressable>
    )
  }
)
