import { memo, type ReactNode } from 'react'
import { Pressable, StyleSheet, View } from 'react-native'
import Text from '@/components/common/Text'
import { useAk } from './useAk'
import { AK_SHAPE } from './tokens'

interface Props {
  label: string
  labelEn?: string
  desc?: string
  danger?: boolean
  right?: ReactNode
  active?: boolean
  last?: boolean
  disabled?: boolean
  onPress?: () => void
  indent?: number
}

export default memo(
  ({
    label,
    labelEn,
    desc,
    danger = false,
    right,
    active = false,
    last = false,
    disabled = false,
    onPress,
    indent = 12,
  }: Props) => {
    const { ak, s } = useAk()

    const rowStyle = {
      height: s(AK_SHAPE.rowMinH),
      flexDirection: 'row' as const,
      alignItems: 'center' as const,
      paddingLeft: s(indent),
      paddingRight: s(12),
      borderBottomWidth: last ? 0 : StyleSheet.hairlineWidth,
      borderBottomColor: ak.borderSubtle,
      opacity: disabled ? 0.45 : 1,
    }

    const content = (
      <>
        <View
          style={{
            width: s(2),
            height: s(16),
            marginRight: s(8),
            backgroundColor: danger ? ak.danger : active ? ak.accent : ak.borderStrong,
          }}
        />
        <View
          style={{
            flex: 1,
            minWidth: 0,
            flexDirection: 'row',
            alignItems: 'baseline',
          }}
        >
          <Text
            size={15}
            color={danger ? ak.danger : active ? ak.fg : ak.fgSecondary}
            numberOfLines={1}
            style={{ fontWeight: '500', flexShrink: 1 }}
          >
            {label}
          </Text>
          {desc ? (
            <Text
              size={10}
              color={ak.fgSubtle}
              numberOfLines={1}
              style={{ marginLeft: s(8), flexShrink: 1 }}
            >
              {desc}
            </Text>
          ) : null}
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
        {right}
      </>
    )

    if (!onPress) return <View style={rowStyle}>{content}</View>

    return (
      <Pressable
        onPress={onPress}
        disabled={disabled}
        accessibilityRole="button"
        accessibilityState={{ disabled }}
        style={({ pressed }) => [
          rowStyle,
          pressed && !disabled ? { backgroundColor: ak.accentSubtle } : null,
        ]}
      >
        {content}
      </Pressable>
    )
  }
)
