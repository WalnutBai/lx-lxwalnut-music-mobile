import { Fragment, memo, useState, useEffect, useRef } from 'react'
import { ScrollView, TouchableOpacity, View, Dimensions } from 'react-native'
import { useNavActiveId, useStatusbarHeight } from '@/store/common/hook'
import { useTheme } from '@/store/theme/hook'
import { Icon } from '@/components/common/Icon'
import { createStyle, exitApp as backHome, toast, confirmDialog } from '@/utils/tools'
import type { InitState } from '@/store/common/state'
import {
  exitApp,
  getLastDriveNavId,
  getLastOnlinePlaylistNavId,
  setNavActiveId,
} from '@/core/common'
import { BorderWidths } from '@/theme'
import { useSettingValue } from '@/store/setting/hook'
import { getCutoutLeftPx } from '@/utils/nativeModules/utils'
import { getIconSize, getPageScale } from '@/utils/pixelRatio'
import { useWindowSize } from '@/utils/hooks'
import commonState from '@/store/common/state'
import { navigations } from '@/navigation'
import {
  closeToolPage,
  getToolPage,
  openToolPage,
  useToolPage,
  type ToolPageKey,
} from '@/core/toolOverlay'
import { useSidebarFontColor } from '@/store/theme/hook'
import { NAV_GROUP_OF, useSidebarNav, useSidebarToolRows } from '../sidebarNav'
import { SIDEBAR_ICON_SIZE, renderSidebarIcon } from '../sidebarIcon'

const NAV_WIDTH = 68
// 与「首页」「我的」当前选中图标一致：横屏侧栏所有按钮选中时统一使用网易红
const SIDEBAR_ACTIVE_ICON_COLOR = '#E8434A'

const useAsideScale = () => {
  const { width } = useWindowSize()
  const k = getPageScale(width)
  const iconSize = (v: number) => (k > 1 ? Math.round(v * k) : getIconSize(v))
  return { k, iconSize }
}

const useCutoutLeft = () => {
  const [cutoutLeftDp, setCutoutLeftDp] = useState(() => {
    const screen = Dimensions.get('screen')
    const win = Dimensions.get('window')
    return Math.max(0, screen.width - win.width)
  })

  useEffect(() => {
    const update = () => {
      void getCutoutLeftPx().then((px: number) => {
        const { PixelRatio } = require('react-native')
        setCutoutLeftDp(px > 0 ? Math.round(px / PixelRatio.get()) : 0)
      })
    }
    update()
    const sub = Dimensions.addEventListener('change', update)
    return () => sub?.remove()
  }, [])

  return cutoutLeftDp
}

const styles = createStyle({
  container: {
    flexGrow: 0,
    // flex: 1,
    // alignItems: 'center',
    // justifyContent: 'center',
    // padding: 10,
    borderRightWidth: BorderWidths.normal,
    paddingBottom: 10,
    width: NAV_WIDTH,
  },
  header: {
    paddingTop: 15,
    paddingBottom: 15,
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
  },
  headerText: {
    textAlign: 'center',
    marginLeft: 16,
  },
  menus: {
    flex: 1,
  },
  list: {
    // paddingTop: 10,
    paddingBottom: 15,
  },
  menuItem: {
    flexDirection: 'row',
    paddingTop: 15,
    paddingBottom: 15,
    // paddingLeft: 25,
    // paddingRight: 25,
    justifyContent: 'center',
    alignItems: 'center',
    // backgroundColor: 'rgba(0, 0, 0, 0.2)',
  },
  iconContent: {
    // width: 24,
    // backgroundColor: 'rgba(0, 0, 0, 0.2)',
    alignItems: 'center',
  },
  text: {
    paddingLeft: 15,
    // fontWeight: '500',
  },
  divider: {
    height: 1,
    backgroundColor: 'rgba(255, 255, 255, 0.1)',
    marginVertical: 4,
    marginHorizontal: 12,
  },
})

const Header = ({ onLogoPress }: { onLogoPress?: () => void }) => {
  const theme = useTheme()
  const statusBarHeight = useStatusbarHeight()
  const { iconSize } = useAsideScale()

  const logo = (
    <Icon name="logo" color={theme['c-primary-dark-100-alpha-300']} rawSize={iconSize(22)} />
  )

  return (
    <View style={{ paddingTop: statusBarHeight }}>
      {/*
        2026-11-05: landscape no longer has "tap the logo to open the drawer" (that second
        sidebar is gone). Without `onLogoPress` the logo is a plain icon, not a fake button.
      */}
      {onLogoPress ? (
        <TouchableOpacity
          style={styles.header}
          onPress={onLogoPress}
          accessibilityRole="button"
          accessibilityLabel="展开侧栏"
        >
          {logo}
        </TouchableOpacity>
      ) : (
        <View style={styles.header}>{logo}</View>
      )}
    </View>
  )
}

type IdType = InitState['navActiveId'] | 'nav_exit' | 'back_home'

// 这 5 个入口打开的是 tool overlay，不写 navActiveId，选中态由 useToolPage() 决定
const TOOL_KEY_OF_NAV_ID: Partial<Record<IdType, ToolPageKey>> = {
  nav_xiaoai: 'xiaoai',
  nav_download: 'download',
  nav_plugin_manage: 'plugin',
  nav_theme: 'theme',
  nav_setting: 'setting',
}

const ToolBtn = ({ icon, onPress }: { icon: string; onPress: () => void }) => {
  const fontColor = useSidebarFontColor()
  const { iconSize } = useAsideScale()
  return (
    <TouchableOpacity style={styles.menuItem} onPress={onPress}>
      <View style={styles.iconContent}>
        {renderSidebarIcon(icon, iconSize(SIDEBAR_ICON_SIZE), fontColor)}
      </View>
    </TouchableOpacity>
  )
}

const MenuItem = ({
  id,
  icon,
  onPress,
}: {
  id: IdType
  icon: string
  onPress: (id: IdType) => void
}) => {
  const activeId = useNavActiveId()
  const toolPage = useToolPage()
  const theme = useTheme()
  const fontColor = useSidebarFontColor()
  const { iconSize } = useAsideScale()

  const isOnlinePlaylist =
    id === 'nav_my_playlist' &&
    ['nav_my_playlist', 'nav_tx_playlist', 'nav_kg_playlist'].includes(activeId)
  const isOnlineDrive = id === 'nav_onedrive' && activeId === 'nav_webdav'
  const isToolActive = toolPage != null && TOOL_KEY_OF_NAV_ID[id] === toolPage
  const isActive =
    toolPage != null ? isToolActive : activeId === id || isOnlinePlaylist || isOnlineDrive
  const iconColor = isActive ? SIDEBAR_ACTIVE_ICON_COLOR : fontColor

  return isActive ? (
    <View style={{ ...styles.menuItem, backgroundColor: theme['c-primary-background-hover'] }}>
      <View style={styles.iconContent}>
        {renderSidebarIcon(icon, iconSize(SIDEBAR_ICON_SIZE), iconColor)}
      </View>
      {/* <Text style={styles.text} size={14} color={theme['c-primary-font']}>{t(id)}</Text> */}
    </View>
  ) : (
    <TouchableOpacity
      style={styles.menuItem}
      onPress={() => {
        onPress(id)
      }}
    >
      <View style={styles.iconContent}>
        {renderSidebarIcon(icon, iconSize(SIDEBAR_ICON_SIZE), iconColor)}
      </View>
      {/* <Text style={styles.text} size={14}>{t(id)}</Text> */}
    </TouchableOpacity>
  )
}

export default memo(
  ({ onNavigate, onLogoPress }: { onNavigate?: () => void; onLogoPress?: () => void }) => {
    const theme = useTheme()
    const lastExitPressed = useRef(0)
    useEffect(() => {
      return () => {}
    }, [])
    const isCarMode = useSettingValue('common.isCarMode')
    const showExitBtn = useSettingValue('common.showExitBtn')
    const showSidebarFooter = useSettingValue('common.showSidebarFooter')
    const showFixedFooter = isCarMode || showSidebarFooter

    const handlePress = (id: IdType) => {
      switch (id) {
        case 'nav_exit': {
          const now = Date.now()
          if (lastExitPressed.current && now - lastExitPressed.current < 2000) {
            exitApp('Exit Btn')
          } else {
            lastExitPressed.current = now
            toast(global.i18n.t('exit_app_tip_double_press'))
          }
          return
        }
        case 'back_home':
          backHome()
          return
      }

      global.app_event.changeMenuVisible(false)
      /*
        2026-11-05: plugin manage / theme manage / downloads / XiaoAi / settings are **tool
        overlays** now (`openToolPage`). This landscape sidebar used to only call
        `setNavActiveId`, but those pages do not exist in the pager, so tapping those entries in
        landscape did nothing at all. It now matches the portrait `DrawerNav.handlePress`: tool
        entries go through the overlay.
      */
      const toolKey = TOOL_KEY_OF_NAV_ID[id] ?? null
      if (toolKey) {
        openToolPage(toolKey)
        onNavigate?.()
        return
      }
      /*
        2026-11-07: the tool pane only covers the content column, so this aside is still
        tappable while e.g. settings is open. Without this the nav switch would happen
        behind the pane and look like a dead tap.
      */
      if (getToolPage()) closeToolPage()
      const targetId =
        id === 'nav_my_playlist'
          ? getLastOnlinePlaylistNavId()
          : id === 'nav_onedrive'
            ? getLastDriveNavId()
            : id
      setNavActiveId(targetId as InitState['navActiveId'])
      onNavigate?.()
    }

    const handleWebVisualizerPress = () => {
      global.app_event.changeMenuVisible(false)
      navigations.pushVisualizerScreen(
        commonState.componentIds[commonState.componentIds.length - 1]?.id!
      )
    }
    const handleDownloadPress = () => {
      global.app_event.changeMenuVisible(false)
      navigations.pushDownloadManagerScreen(
        commonState.componentIds[commonState.componentIds.length - 1]?.id!
      )
    }
    const { ordered: orderedMenus, menuMap } = useSidebarNav()
    const toolRows = useSidebarToolRows()

    const isLandscapeStretch = useSettingValue('theme.isLandscapeStretch')
    const rawCutoutLeft = useCutoutLeft()
    const cutoutLeft = isLandscapeStretch ? 0 : rawCutoutLeft
    const { k } = useAsideScale()

    return (
      <View
        style={{
          ...styles.container,
          ...(k > 1 ? { width: Math.round(NAV_WIDTH * k) } : null),
          marginLeft: cutoutLeft,
          borderRightColor: theme['c-border-background'],
          backgroundColor: 'transparent',
        }}
      >
        <Header onLogoPress={onLogoPress} />
        <ScrollView style={styles.menus}>
          <View style={styles.list}>
            {orderedMenus.map((menu, index) => {
              const group = NAV_GROUP_OF[menu.id] ?? 'tools'
              if (group === 'tools') return null
              const prevGroup =
                index > 0 ? (NAV_GROUP_OF[orderedMenus[index - 1].id] ?? 'tools') : group
              return (
                <Fragment key={menu.id}>
                  {prevGroup !== group ? <View style={styles.divider} /> : null}
                  <MenuItem id={menu.id} icon={menu.icon} onPress={handlePress} />
                </Fragment>
              )
            })}
            <View style={styles.divider} />
            {toolRows.map((row) => {
              switch (row.id) {
                case 'visualizer':
                  return (
                    <ToolBtn key={row.id} icon={row.icon!} onPress={handleWebVisualizerPress} />
                  )
                default: {
                  const menu = menuMap.get(row.id)
                  return menu ? (
                    <MenuItem key={row.id} id={menu.id} icon={menu.icon} onPress={handlePress} />
                  ) : null
                }
              }
            })}
          </View>
        </ScrollView>
        {showFixedFooter ? <View style={styles.divider} /> : null}
        {showFixedFooter ? <MenuItem id="back_home" icon="home" onPress={handlePress} /> : null}
        {showFixedFooter && showExitBtn ? (
          <MenuItem id="nav_exit" icon="exit2" onPress={handlePress} />
        ) : null}
      </View>
    )
  }
)
