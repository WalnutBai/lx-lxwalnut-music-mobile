import { memo, type ReactNode } from 'react'
import { Pressable, StyleSheet, View } from 'react-native'

import Text from '@/components/common/Text'
import { Icon } from '@/components/common/Icon'
import { SvgIcon } from '@/components/common/SvgIcon'
import { useMenuMetrics } from './menuTokens'

interface Props {
  label: string | ReactNode
  overline?: string
  icon?: string
  svgIcon?: string
  danger?: boolean
  full?: boolean
  disabled?: boolean
  trailing?: ReactNode
  accessibilityLabel?: string
  onPress?: () => void
}

export default memo(
  ({
    label,
    overline,
    icon,
    svgIcon,
    danger = false,
    full = false,
    disabled = false,
    trailing,
    accessibilityLabel,
    onPress,
  }: Props) => {
    const { ak, s, tokens } = useMenuMetrics()
    const color = danger ? ak.danger : ak.fg

    return (
      <Pressable
        onPress={disabled ? undefined : onPress}
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel ?? (typeof label === 'string' ? label : undefined)}
        accessibilityState={{ disabled }}
        style={({ pressed }) => ({
          width: full ? '100%' : '50%',
          minHeight: s(tokens.cellH),
          flexDirection: 'row',
          alignItems: 'center',
          paddingLeft: s(tokens.cellPadX),
          paddingRight: s(10),
          paddingVertical: s(8),
          borderBottomWidth: StyleSheet.hairlineWidth,
          borderBottomColor: ak.borderSubtle,
          backgroundColor: pressed && !disabled ? ak.accentSubtle : 'transparent',
          opacity: disabled ? 0.45 : 1,
        })}
      >
        <View
          style={{
            position: 'absolute',
            left: 0,
            top: s(6),
            bottom: s(6),
            width: s(2),
            backgroundColor: danger ? ak.danger : 'transparent',
          }}
        />
        <View
          style={{
            width: s(tokens.iconBox),
            height: s(tokens.iconBox),
            borderWidth: StyleSheet.hairlineWidth,
            borderColor: danger ? ak.danger : ak.border,
            alignItems: 'center',
            justifyContent: 'center',
            marginRight: s(10),
          }}
        >
          {svgIcon ? (
            <SvgIcon name={svgIcon} rawSize={s(14)} color={color} />
          ) : icon ? (
            <Icon name={icon} rawSize={s(14)} color={color} />
          ) : null}
        </View>
        <View style={{ flexGrow: 1, flexShrink: 1, flexBasis: 0 }}>
          {typeof label === 'string' ? (
            <Text size={13} color={color} numberOfLines={1} style={{ fontWeight: '500' }}>
              {label}
            </Text>
          ) : (
            label
          )}
          {overline ? (
            <Text
              size={7.5}
              color={danger ? ak.danger : ak.fgSubtle}
              numberOfLines={1}
              style={{ marginTop: s(3), fontFamily: 'monospace', letterSpacing: s(1) }}
            >
              {overline}
            </Text>
          ) : null}
        </View>
        {trailing ? (
          <View
            style={{
              marginLeft: s(8),
              paddingHorizontal: s(4),
              paddingVertical: s(3),
              borderWidth: StyleSheet.hairlineWidth,
              borderColor: danger ? ak.danger : ak.border,
            }}
          >
            <Text
              size={7}
              color={danger ? ak.danger : ak.fgSubtle}
              style={{ fontFamily: 'monospace', letterSpacing: s(1) }}
            >
              {trailing}
            </Text>
          </View>
        ) : null}
      </Pressable>
    )
  }
)
