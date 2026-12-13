import { memo, type ReactNode } from 'react'
import { Pressable, StyleSheet } from 'react-native'

import Text from '@/components/common/Text'
import { safeChildren } from '@/utils/safeChildren'
import { useAk } from '@/screens/Home/Views/Setting/prts/useAk'

interface Props {
  label: string
  labelEn?: string
  icon?: ReactNode
  active?: boolean
  onPress?: () => void
}

export default memo(({ label, labelEn, icon, active = false, onPress }: Props) => {
  const { ak, s } = useAk()

  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      style={{
        flex: 1,
        minHeight: s(48),
        alignItems: 'center',
        justifyContent: 'center',
        gap: s(3),
        borderWidth: StyleSheet.hairlineWidth,
        borderColor: active ? ak.accent : ak.borderSubtle,
        backgroundColor: active ? ak.accentSubtle : 'transparent',
      }}
    >
      {safeChildren(icon)}
      <Text size={11} color={active ? ak.fg : ak.fgMuted} numberOfLines={1}>
        {label}
      </Text>
      {labelEn ? (
        <Text size={7.5} color={ak.fgSubtle} numberOfLines={1} style={{ fontFamily: 'monospace' }}>
          {labelEn}
        </Text>
      ) : null}
    </Pressable>
  )
})
