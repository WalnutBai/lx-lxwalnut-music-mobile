import { memo, useMemo, useState, useEffect, useRef } from 'react'
import { ScrollView, TouchableOpacity, View, Dimensions } from 'react-native'
import { useNavActiveId, useStatusbarHeight } from '@/store/common/hook'
import { useTheme } from '@/store/theme/hook'
import { Icon } from '@/components/common/Icon'
import { SvgIcon } from '@/components/common/SvgIcon'
import { createStyle, exitApp as backHome, toast, confirmDialog } from '@/utils/tools'
import { NAV_MENUS } from '@/config/constant'
import type { InitState } from '@/store/common/state'
// import commonState from '@/store/common/state'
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
import { startMusicRecognition } from '@/core/musicRecognition'
import { useSidebarFontColor } from '@/store/theme/hook'

const NAV_WIDTH = 68

// 侧边栏独立缩放：宽度/图标与主页各页面同档（getPageScale，车机 ≈1.9），
// 消除「宽度与图标被 1.3 封顶曲线压小、页面主体却在全量档」的失衡。
// 手机（≤869dp）k=1：宽度保持 createStyle 既有值、图标走既有 getIconSize 值，逐像素不变。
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

const Header = ({ onNavigate }: { onNavigate?: () => void }) => {
  const theme = useTheme()
  const statusBarHeight = useStatusbarHeight()
  const { iconSize } = useAsideScale()

  const handleLogoPress = () => {
    setNavActiveId('nav_love')
    // 推栈屏（如歌手详情）里点侧栏要先退回首页，否则只改了首页当前页、被推栈屏盖住，
    // 用户看到的就是「点了没反应」
    onNavigate?.()
  }

  return (
    <View style={{ paddingTop: statusBarHeight }}>
      <TouchableOpacity style={styles.header} onPress={handleLogoPress}>
        <Icon name="logo" color={theme['c-primary-dark-100-alpha-300']} rawSize={iconSize(22)} />
      </TouchableOpacity>
    </View>
  )
}

const renderIcon = (icon: string, size: number, color: string) => {
  // size 已由调用方按侧栏系数算好（useAsideScale.iconSize），这里直接作 rawSize 使用，
  // 跳过 Icon 内部 3.1 大曲线
  if (icon.startsWith('svg:')) {
    return <SvgIcon name={icon.slice(4)} rawSize={size} color={color} />
  }
  return <Icon name={icon} rawSize={size} color={color} />
}

type IdType = InitState['navActiveId'] | 'nav_exit' | 'back_home'

const MenuItem = ({
  id,
  icon,
  onPress,
}: {
  id: IdType
  icon: string
  onPress: (id: IdType) => void
}) => {
  // const t = useI18n()
  const activeId = useNavActiveId()
  const theme = useTheme()
  const fontColor = useSidebarFontColor()
  const { iconSize } = useAsideScale()

  // Platform brand colors (only applied in landscape mode)
  const getBrandColor = () => {
    const wyColor = '#E8434A' // NetEase red
    const txColor = '#F7CD34' // QQ yellow
    const kgColor = '#87CEEB' // Kugou sky blue

    const isWy = id === 'nav_my_playlist' || id === 'nav_love'
    const isTx = id === 'nav_tx_playlist'
    const isKg = id === 'nav_kg_playlist'

    if (isWy) return wyColor
    if (isTx) return txColor
    if (isKg) return kgColor
    return undefined
  }

  const brandColor = getBrandColor()
  const isOnlinePlaylist =
    id === 'nav_my_playlist' &&
    ['nav_my_playlist', 'nav_tx_playlist', 'nav_kg_playlist'].includes(activeId)
  const isOnlineDrive = id === 'nav_onedrive' && activeId === 'nav_webdav'
  const isActive = activeId === id || isOnlinePlaylist || isOnlineDrive
  const iconColor = isActive
    ? brandColor || theme['c-primary-font-active']
    : brandColor || fontColor

  return isActive ? (
    <View style={{ ...styles.menuItem, backgroundColor: theme['c-primary-background-hover'] }}>
      <View style={styles.iconContent}>{renderIcon(icon, iconSize(20), iconColor)}</View>
      {/* <Text style={styles.text} size={14} color={theme['c-primary-font']}>{t(id)}</Text> */}
    </View>
  ) : (
    <TouchableOpacity
      style={styles.menuItem}
      onPress={() => {
        onPress(id)
      }}
    >
      <View style={styles.iconContent}>{renderIcon(icon, iconSize(20), iconColor)}</View>
      {/* <Text style={styles.text} size={14}>{t(id)}</Text> */}
    </TouchableOpacity>
  )
}

// onNavigate：可选的「导航后回调」，给推栈屏（如横屏歌手详情）复用同一个侧栏用 ——
// 那些屏是 RNN 推上去的，点侧栏必须先 pop 回首页，否则当前页变了却被推栈屏盖着。
export default memo(({ onNavigate }: { onNavigate?: () => void }) => {
  const theme = useTheme()
  const lastExitPressed = useRef(0)
  useEffect(() => {
    return () => {}
  }, [])
  // console.log('render drawer nav')
  const isCarMode = useSettingValue('common.isCarMode')
  const showExitBtn = useSettingValue('common.showExitBtn')
  const navStatus = useSettingValue('common.navStatus')
  const navOrder = useSettingValue('common.navOrder')
  const uiLayout = useSettingValue('list.uiLayout')
  const fontColor = useSidebarFontColor()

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
    const targetId =
      id === 'nav_my_playlist'
        ? getLastOnlinePlaylistNavId()
        : id === 'nav_onedrive'
          ? getLastDriveNavId()
          : id
    setNavActiveId(targetId as InitState['navActiveId'])
    onNavigate?.()
  }

  const handleMusicRecognitionPress = () => {
    global.app_event.changeMenuVisible(false)
    startMusicRecognition()
  }

  const handleExitPress = () => {
    void confirmDialog({
      message: global.i18n.t('exit_app_tip'),
      confirmButtonText: global.i18n.t('list_remove_tip_button'),
    }).then((isExit) => {
      if (!isExit) return
      exitApp('Exit Btn')
    })
  }
  const handleWebVisualizerPress = () => {
    global.app_event.changeMenuVisible(false)
    navigations.pushVisualizerScreen(
      commonState.componentIds[commonState.componentIds.length - 1]?.id!
    )
  }
  const handleHistoryPress = () => {
    global.app_event.changeMenuVisible(false)
    navigations.pushPlayStatsScreen(
      commonState.componentIds[commonState.componentIds.length - 1]?.id!
    )
  }
  const handleDownloadPress = () => {
    global.app_event.changeMenuVisible(false)
    navigations.pushDownloadManagerScreen(
      commonState.componentIds[commonState.componentIds.length - 1]?.id!
    )
  }

  const filteredNavMenus = useMemo(() => {
    const isV2OrV3 = uiLayout === 'v2' || uiLayout === 'v3'
    // v3 的两个新入口（2026-10-30 用户要求，与竖屏抽屉 `Vertical/DrawerNav.tsx` 同口径）：
    // 首页（nav_love → 样式四 HomePage）与 榜单（nav_top → 样式四 LeaderboardPage）。
    // 横屏侧栏只显示图标、不显示文字，所以这里不涉及改名。
    const allowedIds: Partial<Record<InitState['navActiveId'], true>> = {
      nav_search: true,
      nav_love: true,
      nav_my_playlist: true,
      nav_xiaoai: true,
      // 2026-10-31：v3 也放「本地音乐」入口（与竖屏抽屉 `Vertical/DrawerNav.tsx` 同口径）
      nav_local_music: uiLayout !== 'v2',
      nav_songlist: !isV2OrV3,
      nav_top: uiLayout !== 'v2',
      nav_onedrive: true,
      nav_setting: true,
    }
    return (navOrder || [])
      .filter((id) => allowedIds[id])
      .map((id) => NAV_MENUS.find((menu) => menu.id === id))
      .filter(
        (menu): menu is (typeof NAV_MENUS)[number] =>
          menu !== undefined && (menu.id === 'nav_setting' || (navStatus[menu.id] ?? true))
      )
  }, [navStatus, navOrder, uiLayout])

  const isLandscapeStretch = useSettingValue('theme.isLandscapeStretch')
  const rawCutoutLeft = useCutoutLeft()
  const cutoutLeft = isLandscapeStretch ? 0 : rawCutoutLeft
  const { k, iconSize } = useAsideScale()

  return (
    <View
      style={{
        ...styles.container,
        // 大屏宽度 = 设计宽 × 页系数（与主页各页面同档）；手机 k=1 保持 createStyle 值不变
        ...(k > 1 ? { width: Math.round(NAV_WIDTH * k) } : null),
        marginLeft: cutoutLeft,
        borderRightColor: theme['c-border-background'],
        // 侧栏不再自绘背景：由最外层 Home 的整屏 PageContent 背景直接透出，
        // 保证横屏下侧栏与主屏是「同一张连续图」，而非各自 cover 裁切出的两块。
        backgroundColor: 'transparent',
      }}
    >
      <Header onNavigate={onNavigate} />
      <ScrollView style={styles.menus}>
        <View style={styles.list}>
          {filteredNavMenus.map((menu) => (
            <MenuItem key={menu.id} id={menu.id} icon={menu.icon} onPress={handlePress} />
          ))}
          <View style={styles.divider} />
          {/* 车机模式底部已有独立的退出按钮（nav_exit），默认退出按钮必须隐藏，否则出现两个 */}
          {showExitBtn && !isCarMode ? (
            <TouchableOpacity style={styles.menuItem} onPress={handleExitPress}>
              <View style={styles.iconContent}>
                <Icon name="exit2" rawSize={iconSize(22)} color={fontColor} />
              </View>
            </TouchableOpacity>
          ) : null}
          <TouchableOpacity style={styles.menuItem} onPress={handleMusicRecognitionPress}>
            <View style={styles.iconContent}>
              <SvgIcon name="music-recognition" rawSize={iconSize(22)} color={fontColor} />
            </View>
          </TouchableOpacity>
          <TouchableOpacity style={styles.menuItem} onPress={handleWebVisualizerPress}>
            <View style={styles.iconContent}>
              <SvgIcon name="web-visualizer" rawSize={iconSize(22)} color={fontColor} />
            </View>
          </TouchableOpacity>
          <TouchableOpacity style={styles.menuItem} onPress={handleHistoryPress}>
            <View style={styles.iconContent}>
              <Icon name="music_time" rawSize={iconSize(22)} color={fontColor} />
            </View>
          </TouchableOpacity>
          <TouchableOpacity style={styles.menuItem} onPress={handleDownloadPress}>
            <View style={styles.iconContent}>
              <Icon name="download-2" rawSize={iconSize(22)} color={fontColor} />
            </View>
          </TouchableOpacity>
        </View>
      </ScrollView>
      {isCarMode ? <MenuItem id="back_home" icon="home" onPress={handlePress} /> : null}
      {isCarMode ? <MenuItem id="nav_exit" icon="exit2" onPress={handlePress} /> : null}
    </View>
  )
})
