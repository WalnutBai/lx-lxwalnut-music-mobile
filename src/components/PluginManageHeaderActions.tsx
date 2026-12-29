import { memo, useCallback, useRef } from 'react'
import { StyleSheet, View } from 'react-native'

import Menu, { type MenuType } from '@/components/common/Menu'
import Button, { type BtnType } from '@/components/common/Button'
import { Icon } from '@/components/common/Icon'
import { useSurface, useTheme } from '@/store/theme/hook'
import { useI18n } from '@/lang'
import { updateUserApisFromUrls } from '@/core/userApi'
import { toast } from '@/utils/tools'
import PluginSort, {
  type PluginSortType,
} from '@/screens/Home/Views/Setting/settings/Basic/PluginSort'
import SourceTestPage, { type SourceTestPageType } from '@/screens/Home/Views/SourceTest'
import LinglanApiConfigSheet, {
  type LinglanApiConfigSheetType,
} from '@/components/LinglanApiConfigSheet'

const MENU_ITEM_WIDTH = 156
const MENU_ITEM_HEIGHT = 46

type MenuAction = 'sourceTest' | 'sort' | 'updateAll' | 'linglanApi'

export default memo(() => {
  const theme = useTheme()
  const surface = useSurface()
  const t = useI18n()

  const menuBtnRef = useRef<BtnType>(null)
  const menuRef = useRef<MenuType>(null)
  const sortRef = useRef<PluginSortType>(null)
  const sourceTestRef = useRef<SourceTestPageType>(null)
  const linglanApiRef = useRef<LinglanApiConfigSheetType>(null)

  const menus = [
    { action: 'sourceTest', label: t('setting_basic_source_test_title') },
    { action: 'sort', label: t('plugin_manage_sort') },
    { action: 'updateAll', label: t('user_api_update_all') },
    { action: 'linglanApi', label: t('plugin_manage_api_settings') },
  ] as const

  const showMenu = useCallback(() => {
    menuBtnRef.current?.measure((x, y, width, height, pageX, pageY) => {
      menuRef.current?.show(
        { x: Math.ceil(pageX), y: Math.ceil(pageY), w: Math.ceil(width), h: Math.ceil(height) },
        { width: MENU_ITEM_WIDTH, height: MENU_ITEM_HEIGHT }
      )
    })
  }, [])

  const handleUpdateAll = useCallback(() => {
    void updateUserApisFromUrls()
      .then(({ summary }) => {
        toast(
          t('user_api_update_all_done', {
            num: summary.updated,
            unchanged: summary.unchanged,
            skipped: summary.skipped,
            failed: summary.failed,
          })
        )
      })
      .catch((error: unknown) => {
        toast(
          `${t('user_api_update_failed')}: ${
            error instanceof Error ? error.message : String(error)
          }`
        )
      })
  }, [t])

  const handleMenuPress = useCallback(
    (menu: { action: MenuAction }) => {
      switch (menu.action) {
        case 'sourceTest':
          sourceTestRef.current?.show()
          break
        case 'sort':
          sortRef.current?.show()
          break
        case 'updateAll':
          handleUpdateAll()
          break
        case 'linglanApi':
          linglanApiRef.current?.show()
          break
      }
    },
    [handleUpdateAll]
  )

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
      {}
      <SourceTestPage ref={sourceTestRef} />
      <LinglanApiConfigSheet ref={linglanApiRef} />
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
