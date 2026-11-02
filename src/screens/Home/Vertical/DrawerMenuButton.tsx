import { memo } from 'react'
import { StyleSheet, TouchableOpacity } from 'react-native'
import { useSurface, useTheme } from '@/store/theme/hook'
import { useSettingValue } from '@/store/setting/hook'
import { useHorizontalMode } from '@/utils/hooks'
import { createStyle } from '@/utils/tools'
import { Icon } from '@/components/common/Icon'
import { isDockLayout } from './uiLayout'

export default memo(() => {
  const theme = useTheme()
  const surface = useSurface()
  const isHorizontalMode = useHorizontalMode()
  if (isDockLayout() || isHorizontalMode) return null

  return (
    <TouchableOpacity
      style={[
        styles.btn,
        {
          backgroundColor: surface.surface,
          borderColor: surface.border,
        },
      ]}
      activeOpacity={0.6}
      onPress={() => global.app_event.changeMenuVisible(true)}
      accessibilityRole="button"
      accessibilityLabel="打开菜单"
    >
      <Icon name="menu" size={18} color={theme['c-font']} />
    </TouchableOpacity>
  )
})

const styles = createStyle({
  btn: {
    width: 34,
    height: 34,
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
    marginHorizontal: 2,
  },
})
