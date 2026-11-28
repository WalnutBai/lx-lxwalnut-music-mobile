import { memo, useCallback, useEffect, useRef } from 'react'
import { ScrollView, StyleSheet, TouchableOpacity, View } from 'react-native'
import { useI18n } from '@/lang'
import { useStatusbarHeight, useBgPic } from '@/store/common/hook'
import { useTheme } from '@/store/theme/hook'
import { confirmDialog, createStyle, exitApp as backHome } from '@/utils/tools'
import { NAV_MENUS } from '@/config/constant'
import type { InitState } from '@/store/common/state'
import {
  exitApp,
  getLastDriveNavId,
  getLastOnlinePlaylistNavId,
  setNavActiveId,
} from '@/core/common'
import Text from '@/components/common/Text'
import { useSettingValue } from '@/store/setting/hook'
import { Navigation } from 'react-native-navigation'
import { DEBUG_PANEL_SCREEN } from '@/navigation/screenNames'
import commonState from '@/store/common/state'
import { navigations } from '@/navigation'

import { openToolPage } from '@/core/toolOverlay'
import ImageBackground from '@/components/common/ImageBackground'
import { defaultHeaders } from '@/components/common/Image'
import { useWindowSize } from '@/utils/hooks'
import { getPageScale } from '@/utils/pixelRatio'
import { useSidebarFollowCustomTheme, useSurface } from '@/store/theme/hook'
import themeState from '@/store/theme/state'

import { DARK_MASK_COLOR } from '@/theme'
import { renderProbe } from '@/utils/drawerPerfProbe'
import useBottomInset from '@/hooks/useBottomInset'
import {
  NAV_GROUP_TITLE,
  SIDEBAR_FOOTER_SEQUENCE,
  sidebarMenuLabel,
  useSidebarNav,
  useSidebarToolRows,
} from '../sidebarNav'
import { SIDEBAR_ICON_SIZE, SidebarIcon } from '../sidebarIcon'

const renderIcon = (icon: string, color: string) => (
  <SidebarIcon icon={icon} size={Math.round(SIDEBAR_ICON_SIZE * getPageScale())} color={color} />
)

const useDrawerRowColor = () => {
  const theme = useTheme()
  return theme['c-font']
}

const styles = createStyle({
  container: {
    flex: 1,
  },
  header: {
    paddingTop: 16,
    paddingBottom: 14,
    paddingHorizontal: 18,
  },
  brandRule: {
    width: 16,
    height: 3,
    borderRadius: 2,
    marginBottom: 10,
  },
  headerTitle: {
    fontWeight: '700',
  },
  headerCaption: {
    marginTop: 4,
    letterSpacing: 1,
  },
  menus: {
    flex: 1,
  },
  card: {
    marginHorizontal: 14,
    marginBottom: 8,
    borderRadius: 11,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
  },
  cardTitle: {
    paddingTop: 9,
    paddingBottom: 2,
    paddingHorizontal: 12,
    fontWeight: '700',
    letterSpacing: 0.8,
  },
  menuItem: {
    flexDirection: 'row',
    paddingTop: 10,
    paddingBottom: 10,
    paddingLeft: 12,
    paddingRight: 12,
    alignItems: 'center',
  },
  iconContent: {
    alignItems: 'center',
  },
  text: {
    flex: 1,
    marginLeft: 12,
  },
})

const ActionRow = ({
  icon,
  label,
  onPress,
}: {
  icon: string
  label?: string
  onPress: () => void
}) => {
  const fontColor = useDrawerRowColor()

  return (
    <TouchableOpacity style={styles.menuItem} activeOpacity={1} onPress={onPress}>
      <View style={styles.iconContent}>{renderIcon(icon, fontColor)}</View>
      {label ? (
        <Text style={styles.text} size={14} color={fontColor} numberOfLines={1}>
          {label}
        </Text>
      ) : null}
    </TouchableOpacity>
  )
}

const handleWebVisualizerPress = () => {
  navigations.pushVisualizerScreen(
    commonState.componentIds[commonState.componentIds.length - 1]?.id!
  )
}

const ToolsRows = memo(
  ({ items, onPress }: { items: (typeof NAV_MENUS)[number][]; onPress: (id: IdType) => void }) => {
    const t = useI18n()
    const toolRows = useSidebarToolRows()

    return (
      <>
        {toolRows.map((row) => {
          switch (row.id) {
            case 'visualizer':
              return (
                <ActionRow
                  key={row.id}
                  icon={row.icon!}
                  label={t('nav_web_visualizer')}
                  onPress={handleWebVisualizerPress}
                />
              )
            default: {
              const menu = items.find((item) => item.id === row.id)
              return menu ? (
                <MenuItem key={row.id} id={menu.id} icon={menu.icon} onPress={onPress} />
              ) : null
            }
          }
        })}
      </>
    )
  }
)

const Header = memo(() => {
  const theme = useTheme()
  const statusBarHeight = useStatusbarHeight()
  const tapCountRef = useRef(0)
  const tapTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  const openDebugPanel = () => {
    const componentId = commonState.componentIds[commonState.componentIds.length - 1]?.id
    if (componentId) {
      void Navigation.push(componentId, {
        component: {
          name: DEBUG_PANEL_SCREEN,
          options: {
            topBar: { visible: false },
            statusBar: { drawBehind: true, visible: true },
          },
        },
      })
    }
    global.app_event.changeMenuVisible(false)
  }

  const clearTapTimer = () => {
    if (tapTimerRef.current) {
      clearTimeout(tapTimerRef.current)
      tapTimerRef.current = null
    }
  }

  /*
    Debug panel gesture: 10 taps on the sidebar title inside a 3s window.
  */
  const handleHeaderPress = () => {
    tapCountRef.current += 1
    clearTapTimer()

    if (tapCountRef.current >= 10) {
      tapCountRef.current = 0
      openDebugPanel()
      return
    }

    tapTimerRef.current = setTimeout(() => {
      tapCountRef.current = 0
      tapTimerRef.current = null
    }, 3000)
  }

  useEffect(() => clearTapTimer, [])

  return (
    <View style={{ paddingTop: statusBarHeight }}>
      <TouchableOpacity style={styles.header} onPress={handleHeaderPress} activeOpacity={1}>
        <View style={[styles.brandRule, { backgroundColor: theme['c-primary-font'] }]} />
        <Text style={styles.headerTitle} size={20} color={theme['c-font']}>
          LX-X Music
        </Text>
        <Text style={[styles.headerCaption]} size={9} color={theme['c-font-label']}>
          LIBRARY / PLAYER
        </Text>
      </TouchableOpacity>
    </View>
  )
})

type IdType = InitState['navActiveId'] | 'nav_exit' | 'back_home'

const MenuItem = memo(
  ({ id, icon, onPress }: { id: IdType; icon: string; onPress: (id: IdType) => void }) => {
    const t = useI18n()
    const fontColor = useDrawerRowColor()

    const getMenuLabel = () => {
      // Drawer shows the short label; the page title keeps its i18n key
      if (id === 'nav_local_music') return '本地'
      return t(sidebarMenuLabel(id))
    }

    return (
      <TouchableOpacity
        style={styles.menuItem}
        activeOpacity={1}
        onPress={() => {
          onPress(id)
        }}
      >
        <View style={styles.iconContent}>{renderIcon(icon, fontColor)}</View>
        <Text style={styles.text} size={14} color={fontColor}>
          {getMenuLabel()}
        </Text>
      </TouchableOpacity>
    )
  }
)

export default memo(() => {
  renderProbe('drawer-root')
  const t = useI18n()
  const theme = useTheme()
  const windowSize = useWindowSize()
  const bottomInset = useBottomInset()
  const listPaddingBottom = bottomInset + 6
  const applyGlobalBackground = useSidebarFollowCustomTheme()
  const isAutoTheme = useSettingValue('common.isAutoTheme')
  const isDarkThemeSetting = useSettingValue('common.isDarkTheme')
  const isDarkMode = isAutoTheme ? themeState.shouldUseDarkColors : isDarkThemeSetting
  const surface = useSurface()
  const showExitBtn = useSettingValue('common.showExitBtn')
  const showSidebarFooter = useSettingValue('common.showSidebarFooter')
  const customBgPicPath = useSettingValue('theme.customBgPicPath')
  const blur = theme['bg-blur'] ?? 0
  const picOpacity = theme['bg-opacity']

  const isDynamicBg = useSettingValue('theme.dynamicBg')
  const dynamicBgGlobal = useSettingValue('theme.dynamicBgGlobal')
  const dynamicPic = useBgPic()
  const isLandscape = windowSize.width > windowSize.height
  const themePortraitBg = theme['bg-image']
  const themeLandscapeBg = theme['bg-image-landscape']
  const themeBg = isLandscape
    ? themeLandscapeBg || themePortraitBg
    : themePortraitBg || themeLandscapeBg
  const globalBg =
    customBgPicPath || (isDynamicBg && dynamicBgGlobal ? dynamicPic : null) || themeBg

  const sidebarBgSource =
    typeof globalBg === 'string' ? { uri: globalBg, headers: defaultHeaders } : globalBg
  const staticBgSource = sidebarBgSource
  const showSidebarBg = Boolean(staticBgSource)
  const isPresetBg = typeof globalBg === 'number'

  const handlePress = useCallback((id: IdType) => {
    if (__DEV__) console.log(`[Drawer] press id=${id}`)
    switch (id) {
      case 'nav_exit':
        void confirmDialog({
          message: global.i18n.t('exit_app_tip'),
          confirmButtonText: global.i18n.t('list_remove_tip_button'),
        }).then((isExit) => {
          if (!isExit) return
          exitApp('Exit Btn')
        })
        return
      case 'back_home':
        backHome()
        return
    }
    const toolKey =
      id === 'nav_plugin_manage'
        ? 'plugin'
        : id === 'nav_theme'
          ? 'theme'
          : id === 'nav_download'
            ? 'download'
            : id === 'nav_xiaoai'
              ? 'xiaoai'
              : id === 'nav_setting'
                ? 'setting'
                : null
    if (toolKey) {
      if (__DEV__) console.log(`[Drawer] openToolPage ${toolKey}`)
      global.app_event.changeMenuVisible(false)
      openToolPage(toolKey)
      return
    }
    const targetId =
      id === 'nav_my_playlist'
        ? getLastOnlinePlaylistNavId()
        : id === 'nav_onedrive'
          ? getLastDriveNavId()
          : id

    if (targetId === commonState.navActiveId) {
      global.app_event.changeMenuVisible(false)
      global.state_event.navActiveIdUpdated(targetId as InitState['navActiveId'])
      return
    }
    // Timing origin: everything between this tap and the transition actually moving.
    ;(global as any).__navTapAt = performance.now()
    /*
      Ask the pager for the transition before touching `navActiveId`: that setter
      broadcasts synchronously and costs 146-179ms before the animation can start.
    */
    const handled = (global as any).__homeNavIntent?.(targetId) === true
    if (!handled) setNavActiveId(targetId as InitState['navActiveId'])
  }, [])

  const { groups: navGroups } = useSidebarNav()

  const cardStyle = {
    backgroundColor: surface.surface,
    borderColor: surface.border,
  }

  return (
    <View
      style={{
        ...styles.container,
        backgroundColor: theme['c-root-background'],
      }}
    >
      <View
        pointerEvents="none"
        style={[StyleSheet.absoluteFill, { backgroundColor: theme['c-content-background'] }]}
      />
      {showSidebarBg && !isPresetBg ? (
        <ImageBackground
          pointerEvents="none"
          style={StyleSheet.absoluteFill}
          source={staticBgSource}
          resizeMode="cover"
          blurRadius={blur}
        >
          <View
            style={{
              flex: 1,
              backgroundColor: theme['c-content-background'],
              opacity: 1 - picOpacity / 100,
            }}
          />
        </ImageBackground>
      ) : null}
      {isDarkMode && !isPresetBg ? (
        <View
          pointerEvents="none"
          style={[StyleSheet.absoluteFill, { backgroundColor: DARK_MASK_COLOR }]}
        />
      ) : null}
      <Header />
      <ScrollView
        style={styles.menus}
        contentContainerStyle={{ paddingBottom: listPaddingBottom }}
        showsVerticalScrollIndicator={false}
      >
        {navGroups.map(({ key, items }) => (
          <View key={key} style={[styles.card, cardStyle]}>
            <Text style={styles.cardTitle} size={12} color={theme['c-font']}>
              {t(NAV_GROUP_TITLE[key])}
            </Text>
            {key === 'tools' ? (
              <ToolsRows items={items} onPress={handlePress} />
            ) : (
              items.map((menu) => (
                <MenuItem key={menu.id} id={menu.id} icon={menu.icon} onPress={handlePress} />
              ))
            )}
          </View>
        ))}
        {showSidebarFooter ? (
          <View style={[styles.card, cardStyle]}>
            {SIDEBAR_FOOTER_SEQUENCE.map((row) =>
              row.id === 'nav_exit' ? (
                showExitBtn ? (
                  <ActionRow
                    key={row.id}
                    icon={row.icon}
                    label={t('nav_exit')}
                    onPress={() => handlePress('nav_exit')}
                  />
                ) : null
              ) : (
                <ActionRow
                  key={row.id}
                  icon={row.icon}
                  label={t('back_home')}
                  onPress={() => handlePress(row.id)}
                />
              )
            )}
          </View>
        ) : null}
      </ScrollView>
    </View>
  )
})
