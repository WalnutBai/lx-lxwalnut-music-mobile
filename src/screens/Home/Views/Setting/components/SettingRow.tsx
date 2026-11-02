import { memo } from 'react'

import { Pressable, View } from 'react-native'

import Text from '@/components/common/Text'
import { useTheme } from '@/store/theme/hook'
import { useWindowSize } from '@/utils/hooks'
import { createStyle } from '@/utils/tools'
import { getPageScaleSoft } from '@/utils/pixelRatio'

export interface SettingRowProps {
  label: string
  desc?: string
  right?: React.ReactNode
  onPress?: () => void
  disabled?: boolean
  last?: boolean
}

export default memo(
  ({ label, desc, right, onPress, disabled = false }: SettingRowProps) => {
    const theme = useTheme()
    const { width } = useWindowSize()
    const k = getPageScaleSoft(width)
    const s = (v: number) => Math.round(v * k)

    return (
      <Pressable
        style={[
          styles.row,
          {
            minHeight: s(44),
            paddingHorizontal: s(16),
            paddingVertical: s(8),
            opacity: disabled ? 0.5 : 1,
          },
        ]}
        onPress={onPress}
        disabled={disabled || !onPress}
        android_ripple={{ color: theme['c-primary-light-200-alpha-700'] }}
      >
        <View style={{ flex: 1, marginRight: s(10) }}>
          <Text color={theme['c-font']}>{label}</Text>
          {desc ? (
            <Text style={{ marginTop: s(2) }} size={12} color={theme['c-font-label']}>
              {desc}
            </Text>
          ) : null}
        </View>
        {right}
      </Pressable>
    )
  }
)

const styles = createStyle({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
  },
})
