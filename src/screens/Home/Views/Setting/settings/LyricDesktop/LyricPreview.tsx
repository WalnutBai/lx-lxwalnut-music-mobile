import { memo } from 'react'
import { StyleSheet, View } from 'react-native'

import Text from '@/components/common/Text'
import { useTheme } from '@/store/theme/hook'
import { useAk } from '../../prts/useAk'

interface Props {
  last?: boolean
}

export default memo(({ last = false }: Props) => {
  const theme = useTheme()
  const { s } = useAk()

  return (
    <View
      style={{
        marginTop: s(8),
        paddingHorizontal: s(12),
        paddingVertical: s(10),
        borderTopWidth: StyleSheet.hairlineWidth,
        borderTopColor: theme['c-border-background'],
        marginBottom: last ? 0 : s(8),
      }}
    >
      <Text size={11} color={theme['c-font-label']} numberOfLines={2}>
        歌词预览
      </Text>
    </View>
  )
})
