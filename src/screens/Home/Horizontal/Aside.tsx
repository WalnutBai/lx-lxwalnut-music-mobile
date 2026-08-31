import { memo, useMemo, useState, useEffect, useRef } from 'react'
import { ScrollView, TouchableOpacity, View, Dimensions } from 'react-native'
import { useNavActiveId, useStatusbarHeight, useBgPic } from '@/store/common/hook'
import { useTheme } from '@/store/theme/hook'
import { Icon } from '@/components/common/Icon'
import { SvgIcon } from '@/components/common/SvgIcon'
import { createStyle, exitApp as backHome, toast, confirmDialog } from '@/utils/tools'
import { NAV_MENUS } from '@/config/constant'
import type { InitState } from '@/store/common/state'
// import commonState from '@/store/common/state'
import { exitApp, setNavActiveId } from '@/core/common'
import { BorderWidths } from '@/theme'
import { useSettingValue } from '@/store/setting/hook'
import ImageBackground from '@/components/common/ImageBackground'
import { defaultHeaders } from '@/components/common/Image'
import { getCutoutLeftPx } from '@/utils/nativeModules/utils'
import commonState from '@/store/common/state'
import { navigations } from '@/navigation'
import { startMusicRecognition } from '@/core/musicRecognition'
import { useWindowSize } from '@/utils/hooks'
import { useSidebarFollowCustomTheme, useSidebarFontColor } from '@/store/theme/hook'

const NAV_WIDTH = 68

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

const Header = () => {
  const theme = useTheme()
  const statusBarHeight = useStatusbarHeight()

  const handleLogoPress = () => {
    setNavActiveId('nav_love')
  }

  return (
    <View style={{ paddingTop: statusBarHeight }}>
      <TouchableOpacity style={styles.header} onPress={handleLogoPress}>
        <Icon name="logo" color={theme['c-primary-dark-100-alpha-300']} size={22} />
      </TouchableOpacity>
    </View>
  )
}

type IdType = InitState['navActiveId'] | 'nav_exit' | 'back_home'

const renderIcon = (icon: string, size: number, color: string) => {
  if (icon.startsWith('svg:')) {
    return <SvgIcon name={icon.slice(4)} size={size} color={color} />
  }
  return <Icon name={icon} size={size} color={color} />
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
  // const t = useI18n()
  const activeId = useNavActiveId()
  const theme = useTheme()
  const fontColor = useSidebarFontColor()

  // Platform brand colors (only applied in landscape mode)
  const getBrandColor = () => {
    const wyColor = '#E8434A' // NetEase red
    const txColor = '#F7CD34' // QQ yellow
    const kgColor = '#87CEEB' // Kugou sky blue

    const isWy = id === 'nav_my_playlist' || id === 'nav_love'
    const isTx = id === 'nav_tx_daily_rec' || id === 'nav_tx_playlist'
    const isKg = id === 'nav_kg_daily_rec' || id === 'nav_kg_playlist'

    if (isWy) return wyColor
    if (isTx) return txColor
    if (isKg) return kgColor
    return undefined
  }

  const brandColor = getBrandColor()
  const iconColor =
    activeId === id ? brandColor || theme['c-primary-font-active'] : brandColor || fontColor

  return activeId == id ? (
    <View style={{ ...styles.menuItem, backgroundColor: theme['c-primary-background-hover'] }}>
      <View style={styles.iconContent}>{renderIcon(icon, 20, iconColor)}</View>
      {/* <Text style={styles.text} size={14} color={theme['c-primary-font']}>{t(id)}</Text> */}
    </View>
  ) : (
    <TouchableOpacity
      style={styles.menuItem}
      onPress={() => {
        onPress(id)
      }}
    >
      <View style={styles.iconContent}>{renderIcon(icon, 20, iconColor)}</View>
      {/* <Text style={styles.text} size={14}>{t(id)}</Text> */}
    </TouchableOpacity>
  )
}

export default memo(() => {
  const theme = useTheme()
  const windowSize = useWindowSize()
  const isCustomTheme = useSidebarFollowCustomTheme()
  const lastExitPressed = useRef(0)
  // console.log('render drawer nav')
  const isCarMode = useSettingValue('common.isCarMode')
  const showExitBtn = useSettingValue('common.showExitBtn')
  const navStatus = useSettingValue('common.navStatus')
  const navOrder = useSettingValue('common.navOrder')
  const navGroupEnabled = useSettingValue('common.navGroupEnabled')
  const navFlatOrder = useSettingValue('common.navFlatOrder')
  const isDynamicBg = useSettingValue('theme.dynamicBg')
  const isSidebarDynamicBg = useSettingValue('theme.sidebarDynamicBg')
  const dynamicPic = useBgPic()
  const customBgPicPath = useSettingValue('theme.customBgPicPath')
  const pic = customBgPicPath || dynamicPic
  const blur = useSettingValue('theme.blur')
  const picOpacity = useSettingValue('theme.picOpacity')

  // 自定义主题：把主题背景图（bg-image 竖横屏互备）应用到侧边栏；
  // 预设主题：保持原有动态封面背景逻辑（dynamicBg + sidebarDynamicBg）
  const isLandscape = windowSize.width > windowSize.height
  const themePortraitBg = theme['bg-image']
  const themeLandscapeBg = theme['bg-image-landscape']
  const themeBg = isCustomTheme
    ? isLandscape
      ? themeLandscapeBg || themePortraitBg
      : themePortraitBg || themeLandscapeBg
    : undefined
  const hasThemeBg = isCustomTheme && !!themeBg
  const sidebarBgSource = hasThemeBg
    ? { uri: themeBg as string, headers: defaultHeaders }
    : pic
      ? { uri: pic, headers: defaultHeaders }
      : undefined
  const showSidebarBg = hasThemeBg || (isDynamicBg && isSidebarDynamicBg && pic)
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
    setNavActiveId(id as any)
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
    // 与竖屏侧边栏（DrawerNav）保持一致：分组关闭时使用 navFlatOrder，分组开启时使用 navOrder。
    // 修复：此前横屏永远读 navOrder，竖屏分组关闭时读 navFlatOrder，导致横竖屏侧边栏排序不一致。
    const order = navGroupEnabled
      ? navOrder
      : navFlatOrder && navFlatOrder.length > 0
        ? navFlatOrder
        : navOrder
    if (!order)
      return NAV_MENUS.filter(
        (menu) =>
          !['nav_play_history', 'nav_daily_rec', 'nav_tx_daily_rec', 'nav_kg_daily_rec'].includes(
            menu.id
          ) &&
          (menu.id === 'nav_setting' || (navStatus[menu.id] ?? true))
      )

    return order
      .filter(
        (id) =>
          !['nav_play_history', 'nav_daily_rec', 'nav_tx_daily_rec', 'nav_kg_daily_rec'].includes(
            id
          )
      )
      .map((id) => NAV_MENUS.find((menu) => menu.id === id))
      .filter(
        (menu): menu is (typeof NAV_MENUS)[number] =>
          menu !== undefined && (menu.id === 'nav_setting' || (navStatus[menu.id] ?? true))
      )
  }, [navStatus, navOrder, navFlatOrder, navGroupEnabled])

  const isLandscapeStretch = useSettingValue('theme.isLandscapeStretch')
  const rawCutoutLeft = useCutoutLeft()
  const cutoutLeft = isLandscapeStretch ? 0 : rawCutoutLeft

  return (
    <View
      style={{
        ...styles.container,
        marginLeft: cutoutLeft,
        borderRightColor: theme['c-border-background'],
        backgroundColor: showSidebarBg ? 'transparent' : undefined,
      }}
    >
      {showSidebarBg && sidebarBgSource ? (
        <ImageBackground
          style={{
            position: 'absolute',
            left: -cutoutLeft,
            top: 0,
            bottom: 0,
            right: 0,
          }}
          source={sidebarBgSource}
          resizeMode="cover"
          blurRadius={hasThemeBg ? undefined : blur}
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
          {filteredNavMenus.map((menu) => (
            <MenuItem key={menu.id} id={menu.id} icon={menu.icon} onPress={handlePress} />
          ))}
          <View style={styles.divider} />
          {showExitBtn ? (
            <TouchableOpacity style={styles.menuItem} onPress={handleExitPress}>
              <View style={styles.iconContent}>
                <Icon name="exit2" size={22} color={fontColor} />
              </View>
            </TouchableOpacity>
          ) : null}
          <TouchableOpacity style={styles.menuItem} onPress={handleMusicRecognitionPress}>
            <View style={styles.iconContent}>
              <SvgIcon name="music-recognition" size={22} color={fontColor} />
            </View>
          </TouchableOpacity>
          <TouchableOpacity style={styles.menuItem} onPress={handleWebVisualizerPress}>
            <View style={styles.iconContent}>
              <SvgIcon name="web-visualizer" size={22} color={fontColor} />
            </View>
          </TouchableOpacity>
          <TouchableOpacity style={styles.menuItem} onPress={handleHistoryPress}>
            <View style={styles.iconContent}>
              <Icon name="music_time" size={22} color={fontColor} />
            </View>
          </TouchableOpacity>
          <TouchableOpacity style={styles.menuItem} onPress={handleDownloadPress}>
            <View style={styles.iconContent}>
              <Icon name="download-2" size={22} color={fontColor} />
            </View>
          </TouchableOpacity>
        </View>
      </ScrollView>
      {isCarMode ? <MenuItem id="back_home" icon="home" onPress={handlePress} /> : null}
      {isCarMode ? <MenuItem id="nav_exit" icon="exit2" onPress={handlePress} /> : null}
    </View>
  )
})
