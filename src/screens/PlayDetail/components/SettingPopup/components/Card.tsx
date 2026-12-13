import { memo, type ReactNode } from 'react'
import { StyleSheet, View } from 'react-native'

import Text from '@/components/common/Text'
import { safeChildren } from '@/utils/safeChildren'
import { useTheme } from '@/store/theme/hook'
import { useAk } from '@/screens/Home/Views/Setting/prts/useAk'

interface Props {
  label?: string
  en?: string
  active?: boolean
  children?: ReactNode
}

export default memo(({ label, en, active = false, children }: Props) => {
  const theme = useTheme()
  const { s } = useAk()

  return (
    <View
      style={{
        borderWidth: StyleSheet.hairlineWidth,
        borderColor: active ? theme['c-primary'] : theme['c-border-background'],
        padding: s(10),
        marginBottom: s(8),
      }}
    >
      {label ? (
        <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: s(6), marginBottom: s(6) }}>
          <Text size={12} color={theme['c-font']} numberOfLines={1} style={{ fontWeight: '700' }}>
            {label}
          </Text>
          {en ? (
            <Text size={8} color={theme['c-font-label']} numberOfLines={1} style={{ fontFamily: 'monospace' }}>
              {en}
            </Text>
          ) : null}
        </View>
      ) : null}
      {safeChildren(children)}
    </View>
  )
})
