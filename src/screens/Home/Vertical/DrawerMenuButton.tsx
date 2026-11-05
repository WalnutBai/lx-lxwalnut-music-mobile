import { memo } from 'react'
import { StyleSheet, TouchableOpacity } from 'react-native'
import { useSurface, useTheme } from '@/store/theme/hook'

import { useHorizontalMode } from '@/utils/hooks'
import { createStyle } from '@/utils/tools'
import { Icon } from '@/components/common/Icon'

export default memo(() => {
  const theme = useTheme()
  const surface = useSurface()
  const isHorizontalMode = useHorizontalMode()
  if (isHorizontalMode) return null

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
      onPress={() => {
        /*
          侧边栏失效排查（2026-11-03）：先确认"点击事件到底有没有发出"。
          有这行、但没有 `[侧边栏][打点] openDrawer 请求` → 事件没被抽屉收到；
          两行都有、且 `lockMode=locked-closed` → 被锁死（设置子页 / 全屏详情）。
        */
        if (__DEV__) console.log('[侧边栏][打点] 汉堡点击 → changeMenuVisible(true)')
        global.app_event.changeMenuVisible(true)
      }}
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
