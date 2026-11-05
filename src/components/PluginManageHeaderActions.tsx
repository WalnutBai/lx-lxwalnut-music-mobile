import { memo, useCallback, useRef } from 'react'
import { StyleSheet, View } from 'react-native'

import Menu, { type MenuType } from '@/components/common/Menu'
import Button, { type BtnType } from '@/components/common/Button'
import { Icon } from '@/components/common/Icon'
import { useSurface, useTheme } from '@/store/theme/hook'
import { useI18n } from '@/lang'
import PluginSort, {
  type PluginSortType,
} from '@/screens/Home/Views/Setting/settings/Basic/PluginSort'
import SourceTestPage, {
  type SourceTestPageType,
} from '@/screens/Home/Views/SourceTest'

const MENU_ITEM_WIDTH = 156
const MENU_ITEM_HEIGHT = 46

export default memo(() => {
  const theme = useTheme()
  const surface = useSurface()
  const t = useI18n()

  const menuBtnRef = useRef<BtnType>(null)
  const menuRef = useRef<MenuType>(null)
  const sortRef = useRef<PluginSortType>(null)
  const sourceTestRef = useRef<SourceTestPageType>(null)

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

  const handleMenuPress = useCallback((menu: { action: 'sourceTest' | 'sort' }) => {
    switch (menu.action) {
      case 'sourceTest':
        /*
          ✅ 2026-11-03 与「插件排序」完全同一种进入方式：
          插件排序是一个**独立界面**（自己一个全屏 Modal 盖上来，底下插件管理仍在），
          音源测试现在也是 —— `SourceTestPage` 自己持有 Modal，`show()` 盖上来，返回就退掉。
          不再是"替换掉插件管理那一页"。
        */
        sourceTestRef.current?.show()
        break
      case 'sort':
        sortRef.current?.show()
        break
    }
  }, [])

  return (
    <View style={styles.row}>
      <Button
        ref={menuBtnRef}
        onPress={showMenu}
        style={[styles.btn, { backgroundColor: surface.surface, borderColor: surface.border }]}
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
      {/* 音源测试：与排序一样是独立界面（全屏 Modal），不是换页 */}
      <SourceTestPage ref={sourceTestRef} />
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
