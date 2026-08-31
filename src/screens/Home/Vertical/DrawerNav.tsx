import { memo, useMemo, useRef, useState, useCallback, useEffect } from 'react'
import { ScrollView, TouchableOpacity, View } from 'react-native'
import { useI18n } from '@/lang'
import { useNavActiveId, useStatusbarHeight, useBgPic } from '@/store/common/hook'
import { useTheme } from '@/store/theme/hook'
import { Icon } from '@/components/common/Icon'
import { SvgIcon } from '@/components/common/SvgIcon'
import { confirmDialog, createStyle, exitApp as backHome } from '@/utils/tools'
import { NAV_MENUS, NAV_GROUPS, type NavGroup } from '@/config/constant'
import type { InitState } from '@/store/common/state'
import { exitApp, setNavActiveId } from '@/core/common'
import Text from '@/components/common/Text'
import { useSettingValue } from '@/store/setting/hook'
import { Animated as AnimatedType, Easing } from 'react-native'
import { useMyList } from '@/store/list/hook'
import { Navigation } from 'react-native-navigation'
import { DEBUG_PANEL_SCREEN } from '@/navigation/screenNames'
import commonState from '@/store/common/state'
import { setActiveList } from '@/core/list'
import { navigations } from '@/navigation'
import ImageBackground from '@/components/common/ImageBackground'
import { defaultHeaders } from '@/components/common/Image'
import { startMusicRecognition } from '@/core/musicRecognition'
import { updateSetting } from '@/core/common'
import { useWindowSize } from '@/utils/hooks'
import { useSidebarFollowCustomTheme, useSidebarFontColor } from '@/store/theme/hook'

interface MyListItemProps {
  item: LX.List.MyListInfo
  onPress: () => void
}

const MyListItem = memo(({ item, onPress }: MyListItemProps) => {
  const theme = useTheme()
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
  const theme = useTheme()
  const fontColor = useSidebarFontColor()
  const allList = useMyList()
  const [isExpanded, setExpanded] = useState(false)
  const animation = useRef(new AnimatedType.Value(0)).current
  const contentHeight = useRef(0)

  const toggleCollapse = () => {
    const toValue = isExpanded ? 0 : 1
    AnimatedType.timing(animation, {
      toValue,
      duration: 300,
      easing: Easing.inOut(Easing.ease),
      useNativeDriver: false,
    }).start()
    setExpanded(!isExpanded)
  }

  const handleSelect = useCallback((listId: string) => {
    setNavActiveId('nav_love')
    setActiveList(listId)
    global.app_event.changeMenuVisible(false)
  }, [])

  const animatedHeight = animation.interpolate({
    inputRange: [0, 1],
    outputRange: [0, contentHeight.current],
  })

  const animatedOpacity = animation.interpolate({
    inputRange: [0, 0.5, 1],
    outputRange: [0, 0, 1],
  })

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

      <AnimatedType.View
        style={{ height: animatedHeight, opacity: animatedOpacity, overflow: 'hidden' }}
      >
        <View
          onLayout={(event) => {
            contentHeight.current = event.nativeEvent.layout.height
          }}
          style={{ position: 'absolute', width: '100%' }}
        >
          {allList.map((list) => (
            <MyListItem key={list.id} item={list} onPress={() => handleSelect(list.id)} />
          ))}
        </View>
      </AnimatedType.View>
    </View>
  )
}

const renderIcon = (icon: string, size: number, color: string) => {
  if (icon.startsWith('svg:')) {
    return <SvgIcon name={icon.slice(4)} size={size} color={color} />
  }
  return <Icon name={icon} size={size} color={color} />
}

const CollapsibleGroupItem = ({
  group,
  activeId,
  onPress,
}: {
  group: NavGroup
  activeId: string
  onPress: (id: string) => void
}) => {
  const t = useI18n()
  const theme = useTheme()
  const fontColor = useSidebarFontColor()
  const navGroupExpanded = useSettingValue('common.navGroupExpanded')
  const navGroupOrder = useSettingValue('common.navGroupOrder')
  const navStatus = useSettingValue('common.navStatus')
  const isExpanded = navGroupExpanded[group.id] ?? false
  const animation = useRef(new AnimatedType.Value(isExpanded ? 1 : 0)).current
  const [contentHeight, setContentHeight] = useState(0)

  const orderedChildren = useMemo(() => {
    const savedOrder = navGroupOrder[group.id]
    const childIds =
      savedOrder && savedOrder.length > 0
        ? savedOrder.filter((id) => group.children.includes(id as any))
        : group.children
    return childIds.filter((id) => navStatus[id as keyof typeof navStatus] ?? true)
  }, [group, navGroupOrder, navStatus])

  const toggleCollapse = () => {
    const toValue = isExpanded ? 0 : 1
    AnimatedType.timing(animation, {
      toValue,
      duration: 250,
      easing: Easing.inOut(Easing.ease),
      useNativeDriver: false,
    }).start()
    updateSetting({ 'common.navGroupExpanded': { ...navGroupExpanded, [group.id]: !isExpanded } })
  }

  const animatedHeight = animation.interpolate({
    inputRange: [0, 1],
    outputRange: [0, contentHeight],
  })
  const animatedOpacity = animation.interpolate({ inputRange: [0, 0.5, 1], outputRange: [0, 0, 1] })

  const hasActiveChild = group.children.some((c) => c === activeId)

  return (
    <View>
      <TouchableOpacity style={styles.menuItem} onPress={toggleCollapse}>
        <View style={styles.iconContent}>{renderIcon(group.icon, 20, fontColor)}</View>
        <Text style={styles.text} color={fontColor}>
          {t(group.label as any)}
        </Text>
      </TouchableOpacity>
      <AnimatedType.View
        style={{ height: animatedHeight, opacity: animatedOpacity, overflow: 'hidden' }}
      >
        <View
          onLayout={(e) => {
            setContentHeight(e.nativeEvent.layout.height)
          }}
          style={{ position: 'absolute', width: '100%' }}
        >
          {orderedChildren.map((childId) => {
            const childMenu = NAV_MENUS.find((m) => m.id === childId)
            if (!childMenu) return null
            return (
              <TouchableOpacity
                key={childId}
                style={styles.subMenuItem}
                onPress={() => onPress(childId)}
              >
                <Text size={14} color={fontColor} numberOfLines={1}>
                  {t(childId as any)}
                </Text>
              </TouchableOpacity>
            )
          })}
        </View>
      </AnimatedType.View>
    </View>
  )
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

  return activeId == id ? (
    <View style={{ ...styles.menuItem, backgroundColor: theme['c-primary-background-hover'] }}>
      <View style={styles.iconContent}>{renderIcon(icon, 20, theme['c-primary-font-active'])}</View>
      <Text style={styles.text} color={theme['c-primary-font']}>
        {t(id)}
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
        {t(id)}
      </Text>
    </TouchableOpacity>
  )
}

export default memo(() => {
  const theme = useTheme()
  const windowSize = useWindowSize()
  const isCustomTheme = useSidebarFollowCustomTheme()
  const navStatus = useSettingValue('common.navStatus')
  const navOrder = useSettingValue('common.navOrder')
  const navFlatOrder = useSettingValue('common.navFlatOrder')
  const isShowMyListSubMenu = useSettingValue('list.isShowMyListSubMenu')
  const showExitBtn = useSettingValue('common.showExitBtn')
  const navGroupEnabled = useSettingValue('common.navGroupEnabled')
  const navGroupVisible = useSettingValue('common.navGroupVisible')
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
  const activeId = useNavActiveId()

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
    setNavActiveId(id as any)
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
    // 分组关闭时使用 navFlatOrder，分组开启时使用 navOrder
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

  const visibleGroups = useMemo(() => {
    return NAV_GROUPS.filter((group) => {
      if (navGroupVisible && navGroupVisible[group.id] === false) return false
      return true
    })
  }, [navGroupVisible])

  const groupChildIds = useMemo(() => new Set(NAV_GROUPS.flatMap((g) => g.children)), [])

  const menuWithGroups = useMemo(() => {
    if (!navGroupEnabled) {
      return filteredNavMenus.map((menu) => ({ type: 'menu' as const, menu }))
    }
    const items: Array<
      { type: 'menu'; menu: (typeof NAV_MENUS)[number] } | { type: 'group'; group: NavGroup }
    > = []
    const insertedGroupIds = new Set<string>()
    for (const menu of filteredNavMenus) {
      if (groupChildIds.has(menu.id as any)) {
        const parentGroup = visibleGroups.find((g) => g.children.includes(menu.id as any))
        if (parentGroup && !insertedGroupIds.has(parentGroup.id)) {
          items.push({ type: 'group', group: parentGroup })
          insertedGroupIds.add(parentGroup.id)
        }
        continue
      }
      items.push({ type: 'menu', menu })
    }
    for (const group of visibleGroups) {
      if (!insertedGroupIds.has(group.id)) {
        const order = navOrder || NAV_MENUS.map((m) => m.id)
        const firstChildIdx = order.findIndex((id) => group.children.includes(id as any))
        let insertIdx = items.length
        if (firstChildIdx >= 0) {
          for (let i = 0; i < items.length; i++) {
            const item = items[i]
            const itemOrderIdx = order.indexOf(
              item.type === 'group'
                ? (NAV_GROUPS.find((g) => g.id === item.group.id)?.children[0] as any)
                : item.menu.id
            )
            if (itemOrderIdx > firstChildIdx) {
              insertIdx = i
              break
            }
          }
        }
        items.splice(insertIdx, 0, { type: 'group', group })
      }
    }
    return items
  }, [filteredNavMenus, visibleGroups, groupChildIds, navGroupEnabled])

  return (
    <View
      style={{
        ...styles.container,
        backgroundColor: showSidebarBg ? 'transparent' : theme['c-content-background'],
      }}
    >
      {showSidebarBg && sidebarBgSource ? (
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
          {menuWithGroups.map((item, idx) => {
            if (item.type === 'group') {
              return (
                <CollapsibleGroupItem
                  key={item.group.id}
                  group={item.group}
                  activeId={activeId}
                  onPress={handlePress as any}
                />
              )
            }
            const menu = item.menu
            if (menu.id === 'nav_love') {
              return isShowMyListSubMenu ? (
                <CollapsibleMyListItem key={menu.id} />
              ) : (
                <MenuItem key={menu.id} id={menu.id} icon={menu.icon} onPress={handlePress} />
              )
            }
            return <MenuItem key={menu.id} id={menu.id} icon={menu.icon} onPress={handlePress} />
          })}
        </View>
      </ScrollView>

      <View style={styles.footer}>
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
