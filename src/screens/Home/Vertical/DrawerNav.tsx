import { memo, useMemo, useRef, useState, useCallback, useEffect } from 'react'
import { Platform, ScrollView, TouchableOpacity, View } from 'react-native'
import { useI18n } from '@/lang'
import { useNavActiveId, useStatusbarHeight, useBgPic } from '@/store/common/hook'
import { useTheme } from '@/store/theme/hook'
import { Icon } from '@/components/common/Icon'
import { SvgIcon } from '@/components/common/SvgIcon'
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
import { startMusicRecognition } from '@/core/musicRecognition'
import { useMyList } from '@/store/list/hook'
import { Navigation } from 'react-native-navigation'
import { DEBUG_PANEL_SCREEN } from '@/navigation/screenNames'
import commonState from '@/store/common/state'
import { setActiveList } from '@/core/list'
import { navigations } from '@/navigation'
import ImageBackground from '@/components/common/ImageBackground'
import { defaultHeaders } from '@/components/common/Image'
import { useWindowSize } from '@/utils/hooks'
import { useSidebarFollowCustomTheme, useSidebarFontColor } from '@/store/theme/hook'
import GradientBackground from '@/screens/PlayDetail/components/GradientBackground'
import useBottomInset from '@/hooks/useBottomInset'
import { drawerLog } from '@/utils/webPlayerLog'
import { useThemeGradientBg } from '@/utils/hooks/useThemeGradientBg'

interface MyListItemProps {
  item: LX.List.MyListInfo
  onPress: () => void
}

const MyListItem = memo(({ item, onPress }: MyListItemProps) => {
  const fontColor = useSidebarFontColor()

  return (
    <TouchableOpacity style={styles.subMenuItem} onPress={onPress}>
      <Text size={14} color={fontColor} numberOfLines={1}>
        {item.name}
      </Text>
    </TouchableOpacity>
  )
})

const CollapsibleMyListItem = () => {
  const t = useI18n()
  const fontColor = useSidebarFontColor()
  const allList = useMyList()
  const [isExpanded, setExpanded] = useState(false)

  const toggleCollapse = () => {
    setExpanded((expanded) => !expanded)
  }

  const handleSelect = useCallback((listId: string) => {
    setNavActiveId('nav_love')
    setActiveList(listId)
    // 显式通知「我的列表」页面进入该列表：setActiveList 在 id 未变化时会提前 return
    // 且不发事件，仅靠 activeListId 的变化无法可靠触发「进入列表详情」
    // （试听列表 LIST_IDS.DEFAULT 更是被 FlatListUI 的判断排除在外），
    // 会导致用户点了具体列表却只停在「我的列表」总览。见 FlatListUI 的 openMyList 监听
    global.app_event.openMyList(listId)
    global.app_event.changeMenuVisible(false)
  }, [])

  return (
    <View>
      <TouchableOpacity style={styles.menuItem} onPress={toggleCollapse}>
        <View style={styles.iconContent}>
          <Icon name="love" size={20} color={fontColor} />
        </View>
        <Text style={styles.text} color={fontColor}>
          {t('nav_love')}
        </Text>
      </TouchableOpacity>
      {isExpanded ? (
        <View>
          {allList.map((list) => (
            <MyListItem key={list.id} item={list} onPress={() => handleSelect(list.id)} />
          ))}
        </View>
      ) : null}
    </View>
  )
}


const renderIcon = (icon: string, size: number, color: string) => {
  if (icon.startsWith('svg:')) {
    return <SvgIcon name={icon.slice(4)} size={size} color={color} />
  }
  return <Icon name={icon} size={size} color={color} />
}

const styles = createStyle({
  container: {
    flex: 1,
  },
  header: {
    paddingTop: 40,
    paddingBottom: 50,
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
  subMenuItem: {
    paddingVertical: 12,
    paddingLeft: 55,
    paddingRight: 10,
  },
  list: {
    paddingTop: 10,
    paddingBottom: 10,
  },
  menuItem: {
    flexDirection: 'row',
    paddingTop: 13,
    paddingBottom: 13,
    paddingLeft: 25,
    paddingRight: 25,
    alignItems: 'center',
  },
  iconContent: {
    width: 24,
    alignItems: 'center',
  },
  text: {
    paddingLeft: 20,
  },
  footer: {
    paddingVertical: 5,
    paddingHorizontal: 15,
    flexDirection: 'row',
    justifyContent: 'flex-end',
    alignItems: 'center',
    marginBottom: 4,
  },
  footerSpacer: {
    flex: 1,
  },
  footerBtn: {
    padding: 10,
  },
  longPressHint: {
    fontSize: 10,
    marginLeft: 8,
  },
})

const Header = () => {
  const theme = useTheme()
  const statusBarHeight = useStatusbarHeight()
  const clickCount = useRef(0)
  const clickTimer = useRef<NodeJS.Timeout | null>(null)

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

  const handlePress = () => {
    clickCount.current++

    if (clickTimer.current) {
      clearTimeout(clickTimer.current)
    }

    if (clickCount.current >= 5) {
      clickCount.current = 0
      openDebugPanel()
    } else {
      clickTimer.current = setTimeout(() => {
        clickCount.current = 0
      }, 2000)
    }
  }

  useEffect(() => {
    return () => {
      if (clickTimer.current) {
        clearTimeout(clickTimer.current)
      }
    }
  }, [])

  return (
    <View
      style={{
        paddingTop: statusBarHeight,
        backgroundColor: theme['c-primary-light-700-alpha-500'],
      }}
    >
      <TouchableOpacity style={styles.header} onPress={handlePress} activeOpacity={0.7}>
        <Icon name="logo" color={theme['c-primary-dark-100-alpha-300']} size={28} />
        <Text style={styles.headerText} size={28} color={theme['c-primary-dark-100-alpha-300']}>
          LX-X Music
        </Text>
      </TouchableOpacity>
    </View>
  )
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
  const t = useI18n()
  const activeId = useNavActiveId()
  const theme = useTheme()
  const fontColor = useSidebarFontColor()
  const uiLayout = useSettingValue('list.uiLayout')

  const isActive =
    activeId === id ||
    (id === 'nav_my_playlist' &&
      ['nav_my_playlist', 'nav_tx_playlist', 'nav_kg_playlist'].includes(activeId)) ||
    (id === 'nav_onedrive' && activeId === 'nav_webdav')

  const getMenuLabel = () => {
    if (id === 'nav_my_playlist') return uiLayout === 'v3' ? '音乐库' : '在线歌单'
    if (id === 'nav_onedrive') return '云盘'
    return t(id)
  }

  return isActive ? (
    <View style={{ ...styles.menuItem, backgroundColor: theme['c-primary-background-hover'] }}>
      <View style={styles.iconContent}>{renderIcon(icon, 20, theme['c-primary-font-active'])}</View>
      <Text style={styles.text} color={theme['c-primary-font']}>
        {getMenuLabel()}
      </Text>
    </View>
  ) : (
    <TouchableOpacity
      style={styles.menuItem}
      onPress={() => {
        onPress(id)
      }}
    >
      <View style={styles.iconContent}>{renderIcon(icon, 20, fontColor)}</View>
      <Text style={styles.text} color={fontColor}>
        {getMenuLabel()}
      </Text>
    </TouchableOpacity>
  )
}

export default memo(() => {
  // ── 渲染取证：与抽屉容器的帧采样对照，判断掉帧是否由「过渡期重建侧栏子树」造成 ──
  // 抽屉打开后若这里不打 point，说明侧栏没重建、动画掉帧来自原生渲染/合成，而非 JS。
  const drawerNavRenderSeqRef = useRef(0)
  const drawerNavLastRenderAtRef = useRef(0)
  drawerNavRenderSeqRef.current++
  {
    const now = Date.now()
    drawerLog('渲染', `DrawerNav 第 ${drawerNavRenderSeqRef.current} 次渲染`, {
      距上次: drawerNavLastRenderAtRef.current ? now - drawerNavLastRenderAtRef.current : 0,
    })
    drawerNavLastRenderAtRef.current = now
  }
  const theme = useTheme()
  const windowSize = useWindowSize()
  // 抽屉容器是 top:0/bottom:0 全屏高，底部工具栏会直接贴到屏幕物理底边，
  // 三键导航时被系统导航栏压住导致按钮点不到，这里让出系统栏高度（手势导航/三键导航自适应，不写死数值）
  const bottomInset = useBottomInset()
  const applyGlobalBackground = useSidebarFollowCustomTheme()
  const navStatus = useSettingValue('common.navStatus')
  const navOrder = useSettingValue('common.navOrder')
  const isShowMyListSubMenu = useSettingValue('list.isShowMyListSubMenu')
  const uiLayout = useSettingValue('list.uiLayout')
  const showExitBtn = useSettingValue('common.showExitBtn')
  const isDynamicBg = useSettingValue('theme.dynamicBg')
  const dynamicBgGlobal = useSettingValue('theme.dynamicBgGlobal')
  const dynamicPic = useBgPic()
  const customBgPicPath = useSettingValue('theme.customBgPicPath')
  const blur = useSettingValue('theme.blur')
  const picOpacity = useSettingValue('theme.picOpacity')
  const bgStyle = useSettingValue('playDetail.bgStyle')
  const forceRenderScript = useSettingValue('playDetail.forceRenderScript')

  // 模糊渐变模式：当背景风格为 trueGaussianGradient 且有动态封面时启用
  const useGradient = bgStyle === 'trueGaussianGradient' && isDynamicBg && dynamicBgGlobal && typeof dynamicPic === 'string'

  // 全局开关开启时：自定义背景优先，其次动态封面，最后使用当前主题背景。
  const isLandscape = windowSize.width > windowSize.height
  const themePortraitBg = theme['bg-image']
  const themeLandscapeBg = theme['bg-image-landscape']
  const themeBg = isLandscape
    ? themeLandscapeBg || themePortraitBg
    : themePortraitBg || themeLandscapeBg
  const globalBg =
    customBgPicPath || (isDynamicBg && dynamicBgGlobal ? dynamicPic : null) || themeBg
  const sidebarBgSource = !applyGlobalBackground
    ? undefined
    : typeof globalBg === 'string'
      ? { uri: globalBg, headers: defaultHeaders }
      : globalBg
  /*
    「主题模糊渐变」：用当前主题背景图走播放详情页那条渐变链。
    与上面「动态封面渐变」是同一个渲染链、不同图源，且两者互斥（设置项保证二选一）。
    `applyGlobalBackground`（侧栏跟随全局背景）仍然尊重 —— 关掉时侧栏本来就不带背景图。
    ⚠️ 必须在 showSidebarBg 之前声明（后者要读 themeGradientEnabled）。
  */
  const themeGradientPic = useThemeGradientBg()
  const themeGradientEnabled = applyGlobalBackground && !!themeGradientPic
  const showSidebarBg = Boolean(sidebarBgSource) || useGradient || themeGradientEnabled
  const fontColor = useSidebarFontColor()

  const handlePress = (id: IdType) => {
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
    global.app_event.changeMenuVisible(false)
    const targetId =
      id === 'nav_my_playlist'
        ? getLastOnlinePlaylistNavId()
        : id === 'nav_onedrive'
          ? getLastDriveNavId()
          : id
    setNavActiveId(targetId as InitState['navActiveId'])
  }

  const handleDownloadPress = () => {
    global.app_event.changeMenuVisible(false)
    navigations.pushDownloadManagerScreen(
      commonState.componentIds[commonState.componentIds.length - 1]?.id!
    )
  }
  const handleHistoryPress = () => {
    global.app_event.changeMenuVisible(false)
    navigations.pushPlayStatsScreen(
      commonState.componentIds[commonState.componentIds.length - 1]?.id!
    )
  }
  const handleMusicRecognitionPress = () => {
    global.app_event.changeMenuVisible(false)
    startMusicRecognition()
  }
  const handleWebVisualizerPress = () => {
    global.app_event.changeMenuVisible(false)
    navigations.pushVisualizerScreen(
      commonState.componentIds[commonState.componentIds.length - 1]?.id!
    )
  }
  const filteredNavMenus = useMemo(() => {
    const isV2OrV3 = uiLayout === 'v2' || uiLayout === 'v3'
    const allowedIds: Partial<Record<InitState['navActiveId'], true>> = {
      nav_search: true,
      nav_love: uiLayout !== 'v3',
      nav_my_playlist: true,
      nav_xiaoai: true,
      nav_local_music: !isV2OrV3,
      nav_songlist: !isV2OrV3,
      nav_top: !isV2OrV3,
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

  return (
    <View
      style={{
        ...styles.container,
        backgroundColor: showSidebarBg ? 'transparent' : theme['c-content-background'],
      }}
    >
      {useGradient && typeof dynamicPic === 'string' ? (
        <GradientBackground instanceId="drawer-nav" pic={dynamicPic} blur={blur} trueGaussian forceRenderScript={forceRenderScript} />
      ) : themeGradientEnabled && themeGradientPic ? (
        <GradientBackground instanceId="drawer-nav" pic={themeGradientPic} blur={blur} trueGaussian forceRenderScript={forceRenderScript} />
      ) : showSidebarBg && sidebarBgSource ? (
        <ImageBackground
          style={{
            position: 'absolute',
            left: 0,
            top: 0,
            bottom: 0,
            right: 0,
          }}
          source={sidebarBgSource}
          resizeMode="cover"
          blurRadius={blur}
        >
          <View
            style={{
              flex: 1,
              backgroundColor: theme['c-content-background'],
              opacity: picOpacity / 100,
            }}
          />
        </ImageBackground>
      ) : null}
      <Header />
      <ScrollView style={styles.menus}>
        <View style={styles.list}>
          {filteredNavMenus.map((menu) => {
            if (menu.id === 'nav_love') {
              return isShowMyListSubMenu && uiLayout === 'v1' ? (
                <CollapsibleMyListItem key={menu.id} />
              ) : (
                <MenuItem key={menu.id} id={menu.id} icon={menu.icon} onPress={handlePress} />
              )
            }
            return <MenuItem key={menu.id} id={menu.id} icon={menu.icon} onPress={handlePress} />
          })}
        </View>
      </ScrollView>

      <View style={[styles.footer, { paddingBottom: bottomInset + 5 }]}>
        {showExitBtn ? (
          <>
            <TouchableOpacity style={styles.footerBtn} onPress={() => handlePress('nav_exit')}>
              <Icon name="exit2" size={20} color={fontColor} />
            </TouchableOpacity>
            <View style={styles.footerSpacer} />
          </>
        ) : null}
        <TouchableOpacity style={styles.footerBtn} onPress={handleWebVisualizerPress}>
          <SvgIcon name="web-visualizer" size={25} color={fontColor} />
        </TouchableOpacity>
        <TouchableOpacity style={styles.footerBtn} onPress={handleMusicRecognitionPress}>
          <SvgIcon name="music-recognition" size={25} color={fontColor} />
        </TouchableOpacity>
        <TouchableOpacity style={styles.footerBtn} onPress={handleHistoryPress}>
          <Icon name="music_time" size={25} color={fontColor} />
        </TouchableOpacity>
        <TouchableOpacity style={styles.footerBtn} onPress={handleDownloadPress}>
          <Icon name="download-2" size={22} color={fontColor} />
        </TouchableOpacity>
      </View>
    </View>
  )
})
