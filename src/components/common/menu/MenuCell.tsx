import { memo, type ReactNode } from 'react'
import { Pressable, StyleSheet } from 'react-native'

import Text from '@/components/common/Text'
import { Icon } from '@/components/common/Icon'
import { SvgIcon } from '@/components/common/SvgIcon'
import { useMenuMetrics } from './menuTokens'

interface Props {
  label: string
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
    const { ak, s } = useMenuMetrics()
    const color = danger ? ak.danger : ak.fg

    return (
      <Pressable
        onPress={disabled ? undefined : onPress}
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel ?? label}
        accessibilityState={{ disabled }}
        style={{
          width: full ? '100%' : '48%',
          minHeight: s(52),
          flexDirection: 'row',
          alignItems: 'center',
          gap: s(8),
          paddingHorizontal: s(10),
          paddingVertical: s(6),
          borderWidth: StyleSheet.hairlineWidth,
          borderColor: danger ? ak.danger : ak.borderSubtle,
          opacity: disabled ? 0.45 : 1,
        }}
      >
        {svgIcon ? (
          <SvgIcon name={svgIcon} size={s(18)} color={color} />
        ) : icon ? (
          <Icon name={icon} size={s(18)} color={color} />
        ) : null}
        <Text size={13} color={color} numberOfLines={1} style={{ flex: 1 }}>
          {label}
        </Text>
        {overline ? (
          <Text size={8} color={ak.fgSubtle} numberOfLines={1} style={{ fontFamily: 'monospace' }}>
            {overline}
          </Text>
        ) : null}
        {trailing ? (
          <Text size={8} color={danger ? ak.danger : ak.fgSubtle} style={{ fontFamily: 'monospace' }}>
            {trailing}
          </Text>
        ) : null}
      </Pressable>
    )
  }
)
