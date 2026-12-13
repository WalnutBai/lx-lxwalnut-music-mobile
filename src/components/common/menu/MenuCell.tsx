import { memo, type ReactNode } from 'react'
import { Pressable, StyleSheet } from 'react-native'

import Text from '@/components/common/Text'
import { useTheme } from '@/store/theme/hook'
import { useMenuMetrics } from './menuTokens'

interface Props {
  label: string
  overline?: string
  icon?: ReactNode
  disabled?: boolean
  active?: boolean
  onPress?: () => void
}

export default memo(({ label, overline, icon, disabled = false, active = false, onPress }: Props) => {
  const theme = useTheme()
  const { s } = useMenuMetrics()

  return (
    <Pressable
      onPress={disabled ? undefined : onPress}
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      style={{
        width: '48%',
        minHeight: s(52),
        flexDirection: 'row',
        alignItems: 'center',
        gap: s(6),
        paddingHorizontal: s(10),
        paddingVertical: s(6),
        borderWidth: StyleSheet.hairlineWidth,
        borderColor: active ? theme['c-primary'] : theme['c-border-background'],
        opacity: disabled ? 0.45 : 1,
      }}
    >
      {icon}
      <Text size={13} color={theme['c-font']} numberOfLines={1} style={{ flex: 1 }}>
        {label}
      </Text>
      {overline ? (
        <Text size={8} color={theme['c-font-label']} numberOfLines={1} style={{ fontFamily: 'monospace' }}>
          {overline}
        </Text>
      ) : null}
    </Pressable>
  )
})
