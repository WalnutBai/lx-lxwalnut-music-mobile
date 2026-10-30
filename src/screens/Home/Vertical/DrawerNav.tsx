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
import { useSettingValue, useSidebarPerf } from '@/store/setting/hook'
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
import { useDrawerTransitioning } from '@/components/common/drawerTransition'
import { renderProbe } from '@/utils/drawerPerfProbe'
import useBottomInset from '@/hooks/useBottomInset'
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

const Header = memo(() => {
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
})

type IdType = InitState['navActiveId'] | 'nav_exit' | 'back_home'

/*
  ⚠️ 这里的 memo 不是顺手加的（声核 2026-10-30 的跨域审计）：`DrawerNav` 根上经 `useBgPic`
  订阅了切歌广播，而菜单项只关心「当前激活页 / 主题 / 字色 / 布局档」，与播放态毫无关系。
  不 memo 的话每切一首歌，9 个菜单项 × 4 个 hook 全部跟着重渲染一遍 —— 抽屉关闭态也照付
  （HWUI 只剔除绘制，不剔除 JS 重渲染）。
  前提是 `onPress` 引用稳定：所以根组件里的 `handlePress` 必须 `useCallback`，否则 memo 形同虚设。
*/
const MenuItem = memo(({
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
    // v3 的「音乐库」整页已是样式四的「我的」页（`Vertical/MyPage.tsx`）。
    // 入口名要跟着改，否则抽屉写「音乐库」而页面标题写「我的」。
    if (id === 'nav_my_playlist') return uiLayout === 'v3' ? '我的' : '在线歌单'
    // v3 的两个入口按用户口径命名：nav_love = 首页（样式四 HomePage）、nav_top = 榜单（样式四 LeaderboardPage）
    if (id === 'nav_love' && uiLayout === 'v3') return '首页'
    if (id === 'nav_top' && uiLayout === 'v3') return '榜单'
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
})

/**
 * 抽屉里的真高斯背景层 —— 抽成独立组件的唯一理由是**把开合订阅关在这一层里面**。
 *
 * `DrawerNav` 是 `memo` 无 props 导出，若把 `useDrawerTransitioning()` 写进它的主体，
 * 每次开合都会让整棵菜单树重渲染两遍（开始一次、结束一次）—— 而那正是动画最不该做的事。
 * 订阅落在这里，开合时只有「一层背景」重渲染，菜单树一动不动，memo 也不被破坏。
 *
 * `freezeBlur` 的语义（原生侧 `BlurBackdropViewManager.java:569` 声明 / `:198` 实现，
 * 复用分支 `:276-297`）：尺寸与半径都没变时，`dispatchDraw` 直接复用上一帧已经糊好的结果，
 * 不重录子树、不重跑高斯。抽屉平移时背景图源一帧都不变，所以开合期间冻结是**观感零变化**的。
 *
 * ⚠️ 必须「开合置 true / 结束置 false」，不能常驻冻结：冻结判据只看尺寸与半径、不看内容，
 * 常开会让换歌后的封面不更新。
 */
const DrawerGaussianBg = memo(
  ({ pic, blur, forceRenderScript }: { pic: string; blur: number; forceRenderScript: boolean }) => {
    const transitioning = useDrawerTransitioning()
    return (
      <GradientBackground
        instanceId="drawer-nav"
        pic={pic}
        blur={blur}
        trueGaussian
        freezeBlur={transitioning}
        forceRenderScript={forceRenderScript}
      />
    )
  }
)

export default memo(() => {
  /*
    渲染计数探针（测帧的 `renderProbe`，`__DEV__` 外 no-op）：切歌前后读本组件的**渲染次数**增量。
    判读口径由测帧定：增量 1 = memo 守住了，>1 = 被击穿。
    ⚠️ 别拿 JS 帧直方图判这件事 —— 一次远小于一帧预算的重渲染在 rAF 间隔里根本不出现，
    会显示成「零帧异常」，被读成「没打醒抽屉」，正好是反结论（测帧 2026-10-30 的更正）。
  */
  renderProbe('drawer-root')
  const theme = useTheme()
  const windowSize = useWindowSize()
  // 抽屉容器是 top:0/bottom:0 全屏高，底部工具栏会直接贴到屏幕物理底边，
  // 三键导航时被系统导航栏压住导致按钮点不到，这里让出系统栏高度（手势导航/三键导航自适应，不写死数值）
  const bottomInset = useBottomInset()
  /*
    ⚠️ 底部安全间距只在「悬浮播放器」模式下才需要（2026-09-27）：
    - 悬浮模式：播放器是 absolute 悬浮层，会盖在抽屉之上，底部 5 个按钮必须让出系统栏高度
      （bottomInset 由原生兜底，三键导航隐藏时也不归零，所以金刚键不会压住悬浮播放器与按钮）。
    - 固定模式：播放器是流式元素、在布局里占位，抽屉高度已经不含播放器，按钮下方就是抽屉自己的底边，
      再让出 bottomInset 就会多出一截空白、按钮贴不到底，界面看着割裂 —— 此时间距归零。
  */
  const isFixedBottomPlayer = useSettingValue('player.isFixedBottomPlayer')
  const footerPaddingBottom = isFixedBottomPlayer ? 0 : bottomInset + 5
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
  /*
    真高斯链的图源：动态封面 / 主题背景图，二选一（两档开关互斥，见设置项）。
    `null` = 这条链本来就不该出现，一个元素都不渲染。
  */
  const gaussianPic =
    useGradient && typeof dynamicPic === 'string'
      ? dynamicPic
      : themeGradientEnabled && themeGradientPic
        ? themeGradientPic
        : null
  const perf = useSidebarPerf()
  /*
    低档（`common.sidebarPerf === 'low'`）不是「把背景层砍掉」，而是把**模糊算法换成一劳永逸的那种**：

    - 标准档：真高斯链（`GradientBackground trueGaussian`）。原生按 `dispatchDraw` 逐帧重算，
      抽屉平移时每帧都在搬一张实时高斯 —— 开合期间用 `freezeBlur` 冻结掉（见 `DrawerGaussianBg`）。
    - 低档：`ImageBackground` 的 `blurRadius`，Fresco 解码期一次性后处理并缓存，之后就是位图。
      图源与标准档**同源**，所以静止时照样有模糊，只是质感差一档。

    ⚠️ 不要改成 low 直接 `null` 掉背景：那样抽屉背后会露出纯色 `theme['c-content-background']`，
    静止时也没有模糊，视觉落差比掉帧更扎眼（底座判断，已采纳）。
  */
  const staticBgSource =
    perf === 'low' && gaussianPic
      ? { uri: gaussianPic, headers: defaultHeaders }
      : sidebarBgSource
  const showSidebarBg = Boolean(gaussianPic) || Boolean(staticBgSource)
  const fontColor = useSidebarFontColor()

  /*
    必须 useCallback：这个函数是 `MenuItem`（已 memo）的 `onPress`，引用一变 memo 就全废。
    依赖为空是成立的 —— 函数体内只用了模块级导入与 `global`，不读任何组件状态。
  */
  const handlePress = useCallback((id: IdType) => {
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
  }, [])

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
    // 值域写 boolean 而不是字面量 true：下面有几项是「按布局档位算出来的条件」（`uiLayout !== 'v3'`），
    // 用 `Partial<Record<..., true>>` 会让这四项直接 TS2322（boolean 不能赋给 true）。
    // 消费处 `.filter((id) => allowedIds[id])` 语义不变。
    /*
      2026-10-30 用户要求：样式三侧边栏补两个入口 ——「首页」与「榜单」，
      两者都要打开**样式四**的页面（不是样式三原来的页面，也不是歌单页）：
      - `nav_love` → 样式四 `HomePage`（`Vertical/Main.tsx` 的 pages 表），入口名显示「首页」；
      - `nav_top`  → 样式四 `LeaderboardPage`，入口名显示「榜单」。
    */
    const allowedIds: Partial<Record<InitState['navActiveId'], boolean>> = {
      nav_search: true,
      nav_love: true,
      nav_my_playlist: true,
      nav_xiaoai: true,
      // 2026-10-31：v3 也放「本地音乐」入口（`nav_local_music` → `Views/LocalMusic`）；
      // v2 仍把它收在音乐库里，不单独出入口
      nav_local_music: uiLayout !== 'v2',
      nav_songlist: !isV2OrV3,
      nav_top: uiLayout !== 'v2',
      nav_onedrive: true,
      nav_setting: true,
    }
    const menus = (navOrder || [])
      .filter((id) => allowedIds[id])
      .map((id) => NAV_MENUS.find((menu) => menu.id === id))
      .filter(
        (menu): menu is (typeof NAV_MENUS)[number] =>
          menu !== undefined && (menu.id === 'nav_setting' || (navStatus[menu.id] ?? true))
      )
    /*
      v3：用户要求「首页」排在「搜索」上面。顺序来自用户可排序的 `common.navOrder`
      （默认表里 `nav_search` 在第一、`nav_love` 在其后），所以这里对 v3 把 nav_love
      提到最前 —— 只改抽屉里的显示顺序，不动用户持久化的 navOrder。
    */
    if (uiLayout === 'v3') {
      const loveIndex = menus.findIndex((menu) => menu.id === 'nav_love')
      if (loveIndex > 0) menus.unshift(menus.splice(loveIndex, 1)[0])
    }
    return menus
  }, [navStatus, navOrder, uiLayout])

  return (
    <View
      style={{
        ...styles.container,
        backgroundColor: showSidebarBg ? 'transparent' : theme['c-content-background'],
      }}
    >
      {gaussianPic && perf === 'standard' ? (
        <DrawerGaussianBg
          pic={gaussianPic}
          blur={blur}
          forceRenderScript={forceRenderScript}
        />
      ) : staticBgSource ? (
        <ImageBackground
          style={{
            position: 'absolute',
            left: 0,
            top: 0,
            bottom: 0,
            right: 0,
          }}
          source={staticBgSource}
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

      <View
        style={[
          styles.footer,
          { paddingBottom: footerPaddingBottom, marginBottom: isFixedBottomPlayer ? 0 : 4 },
        ]}
      >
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
