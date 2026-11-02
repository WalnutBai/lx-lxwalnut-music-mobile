import { memo, useCallback, useRef } from 'react'
import { StyleSheet, TouchableOpacity, View } from 'react-native'

import Menu, { type MenuType } from '@/components/common/Menu'
import Button, { type BtnType } from '@/components/common/Button'
import { Icon } from '@/components/common/Icon'
import { useSurface, useTheme } from '@/store/theme/hook'
import { useI18n } from '@/lang'
import { requestSettingSolo } from '@/core/settingSoloRequest'
import { setNavActiveId } from '@/core/common'
import PluginSort, { type PluginSortType } from '@/screens/Home/Views/Setting/settings/Basic/PluginSort'

const MENU_ITEM_WIDTH = 156
const MENU_ITEM_HEIGHT = 46

export default memo(() => {
  const theme = useTheme()
  const surface = useSurface()
  const t = useI18n()

  const menuBtnRef = useRef<BtnType>(null)
  const menuRef = useRef<MenuType>(null)
  const sortRef = useRef<PluginSortType>(null)

  const menus = [
    { action: 'sourceTest', label: t('setting_basic_source_test_title') },
    { action: 'sort', label: t('plugin_manage_sort') },
  ] as const

  const showMenu = useCallback(() => {
    menuBtnRef.current?.measure((x, y, width, height, pageX, pageY) => {
      menuRef.current?.show(
        { x: Math.ceil(pageX), y: Math.ceil(pageY), w: Math.ceil(width), h: Math.ceil(height) },
        { width: MENU_ITEM_WIDTH, height: MENU_ITEM_HEIGHT }
      )
    })
  }, [])

  const handleMenuPress = useCallback(
    (menu: { action: 'sourceTest' | 'sort' }) => {
      switch (menu.action) {
        case 'sourceTest':
          /*
            2026-11-02 修「点了没反应」：插件管理是独立页，设置容器不在前台（横屏甚至没挂载），
            光发独占请求没人消费 —— 竖屏是设置页被悄悄置成音源测试详情、界面毫无变化，
            横屏则请求一直挂在 pending 里。
            所以必须**先发请求、再切到设置页**：
            - 竖屏设置页常驻已订阅 → 请求立即被消费，切过去就是音源测试；
            - 横屏设置页此刻未挂载 → 请求留在 pending，切过去挂载时由 applySolo 消费。
            顺序不能反：先切页的话，竖屏设置页会先渲染分组列表再被置成详情，多一帧闪烁。
          */
          requestSettingSolo('sourceTest')
          setNavActiveId('nav_setting')
          break
        case 'sort':
          sortRef.current?.show()
          break
      }
    },
    []
  )

  return (
    <View style={styles.row}>
      <Button
        ref={menuBtnRef}
        onPress={showMenu}
        style={[
          styles.btn,
          { backgroundColor: surface.surface, borderColor: surface.border },
        ]}
        accessibilityRole="button"
        accessibilityLabel={t('plugin_manage_more')}
      >
        <Icon name="dots-vertical" size={18} color={theme['c-app-bar-font']} />
      </Button>
      <Menu
        ref={menuRef}
        menus={menus}
        width={MENU_ITEM_WIDTH}
        height={MENU_ITEM_HEIGHT}
        fontSize={14}
        onPress={handleMenuPress}
      />
      <PluginSort ref={sortRef} />
    </View>
  )
})

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', paddingRight: 5 },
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
