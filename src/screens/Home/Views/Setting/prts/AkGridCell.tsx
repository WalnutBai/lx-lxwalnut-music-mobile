import { memo, type ReactNode } from 'react'
import { Pressable, StyleSheet, View } from 'react-native'
import Text from '@/components/common/Text'
import { useAk } from './useAk'

export { AkGrid } from './AkGrid'

const CELL_H = 48
const BAR_H = 16
const BOX_SIZE = 18
const BOX_DOT = 8

interface Props {
  label: string
  labelEn?: string
  value?: boolean
  active?: boolean
  odd?: boolean
  last?: boolean
  danger?: boolean
  disabled?: boolean
  onPress?: () => void
  onChange?: (value: boolean) => void
  right?: ReactNode
}

export default memo(
  ({
    label,
    labelEn,
    value,
    active = false,
    odd = false,
    last = false,
    danger = false,
    disabled = false,
    onPress,
    onChange,
    right,
  }: Props) => {
    const { ak, s } = useAk()
    const checked = active || Boolean(value)
    const locked = disabled || (!onPress && !onChange)

    return (
      <Pressable
        onPress={() => {
          if (locked) return
          if (onChange) onChange(!checked)
          else onPress?.()
        }}
        disabled={locked}
        accessibilityRole="radio"
        accessibilityState={{ checked, disabled: locked }}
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
            backgroundColor: pressed && !locked ? ak.accentSubtle : 'transparent',
            opacity: disabled ? 0.45 : 1,
          },
        ]}
      >
        <View
          style={{
            width: s(2),
            height: s(BAR_H),
            marginRight: s(9),
            backgroundColor: danger ? ak.danger : checked ? ak.accent : ak.borderStrong,
          }}
        />
        <View style={{ flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'baseline' }}>
          <Text
            size={13}
            color={danger ? ak.danger : checked ? ak.fg : ak.fgSecondary}
            numberOfLines={1}
            style={{ fontWeight: checked ? '600' : '400', flexShrink: 1 }}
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
              borderColor: checked ? ak.accent : ak.borderStrong,
              backgroundColor: checked ? ak.accent : 'transparent',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            {checked ? (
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
