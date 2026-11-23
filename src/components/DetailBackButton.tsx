import { memo } from 'react'
import { StyleSheet, TouchableOpacity } from 'react-native'
import { Icon } from '@/components/common/Icon'
import { useSurface, useTheme } from '@/store/theme/hook'
import { createStyle } from '@/utils/tools'

export interface DetailBackButtonProps {
  onPress: () => void
  filled?: boolean
  size?: number
}

export default memo(({ onPress, filled = true, size = 34 }: DetailBackButtonProps) => {
  const theme = useTheme()
  const surface = useSurface()

  return (
    <TouchableOpacity
      activeOpacity={0.6}
      onPress={onPress}
      accessibilityRole="button"
      style={[
        styles.btn,
        {
          width: size,
          height: size,
          borderRadius: size / 2,
          backgroundColor: filled ? surface.surface : 'transparent',
          borderColor: filled ? surface.border : 'transparent',
        },
      ]}
    >
      <Icon name="chevron-left" size={18} color={theme['c-font']} />
    </TouchableOpacity>
  )
})

const styles = createStyle({
  btn: {
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
  },
})
