import { memo } from 'react'
import { StyleSheet, TouchableOpacity } from 'react-native'

import Text from '@/components/common/Text'
import { useTheme } from '@/store/theme/hook'

interface Props {
  label: string
  onPress: () => void
  disabled?: boolean
}

/** "全部更新"按钮：显示在音源插件卡片列表上方。 */
export default memo(({ label, onPress, disabled = false }: Props) => {
  const theme = useTheme()
  return (
    <TouchableOpacity
      style={[styles.btn, { borderColor: theme['c-primary'], opacity: disabled ? 0.5 : 1 }]}
      onPress={onPress}
      disabled={disabled}
      activeOpacity={0.6}
      accessibilityRole="button"
      accessibilityLabel={label}
    >
      <Text size={12} color={theme['c-primary']}>
        {label}
      </Text>
    </TouchableOpacity>
  )
})

const styles = StyleSheet.create({
  btn: {
    alignSelf: 'flex-start',
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 5,
    marginBottom: 4,
  },
})
