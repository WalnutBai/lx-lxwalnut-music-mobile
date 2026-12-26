import { memo } from 'react'
import { StyleSheet, View } from 'react-native'

import Text from '@/components/common/Text'
import { useTheme } from '@/store/theme/hook'
import { setSpText } from '@/utils/pixelRatio'
import { useSettingSectionCount } from '../components/Section'
import { useAk } from './useAk'

export default memo(({ count: countProp }: { count?: number }) => {
  const theme = useTheme()
  const { ak } = useAk()
  const liveCount = useSettingSectionCount()
  const count = countProp ?? liveCount

  return (
    <View style={styles.settingCount}>
      <Text
        size={12}
        color={ak.accent}
        style={{
          fontFamily: 'monospace',
          fontWeight: '700',
          fontSize: setSpText(12),
          letterSpacing: 0.6,
        }}
      >
        {String(count).padStart(2, '0')}
      </Text>
      <Text
        size={10}
        color={theme['c-app-bar-font']}
        style={{
          fontFamily: 'monospace',
          fontWeight: '700',
          fontSize: setSpText(10),
          letterSpacing: 1.4,
          opacity: 0.55,
        }}
      >
        GROUPS
      </Text>
    </View>
  )
})

const styles = StyleSheet.create({
  settingCount: {
    flexShrink: 0,
    marginRight: 8,
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 5,
  },
})
