import { useEffect, useRef, useState } from 'react'
import { View } from 'react-native'
// import { getWindowSise, onDimensionChange } from '@/utils/tools'
import DrawerNav from './DrawerNav'
import Header from './Header'
import Main from './Main'
import BottomNav from './BottomNav'
import MyPage from './MyPage'
import LeaderboardPage from './LeaderboardPage'
import SearchPage from './SearchPage'
import LibraryPage from './LibraryPage'
import HomePage from './HomePage'
import { useSettingValue } from '@/store/setting/hook'
import { useSettingDetailTitle, useHideHomeHeader, useNavActiveId } from '@/store/common/hook'
import { COMPONENT_IDS } from '@/config/constant'
import DrawerLayoutFixed, {
  type DrawerLayoutFixedType,
} from '@/components/common/DrawerLayoutFixed'
import { scaleSizeW } from '@/utils/pixelRatio'
import { LIQUID_GLASS_SOURCE_ID } from '@/components/player/PlayerBar/LiquidGlass'
import PlayerBar from '@/components/player/PlayerBar'
import { BottomNavHeightProvider } from '@/context/BottomNavHeightContext'
import { setNavActiveId } from '@/core/common'
import { requestOpenMyList } from '@/core/openMyListRequest'
import commonState from '@/store/common/state'

const MAX_WIDTH = scaleSizeW(300)
// ⚠️ 模块加载即求值：此时 pixelRatio 的 scale 依赖的窗口尺寸可能还没就绪，
// 若为 0/NaN 则抽屉「最大宽度」限制实际会被绕过（回退到屏幕宽）。改这里务必先确认窗口尺寸已就绪。

const Content = ({
  componentId,
  floatingPlayerSlot,
}: {
  componentId: string
  floatingPlayerSlot?: React.ReactNode
}) => {
  const drawer = useRef<DrawerLayoutFixedType>(null)
  const drawerLayoutPosition = useSettingValue('common.drawerLayoutPosition')
  const settingDetailTitle = useSettingDetailTitle()
  // 有整屏覆盖的子页面（歌单详情等）打开时抽屉必须一起锁死（竖屏详情页是铺满全屏的）：
  // 覆盖层只是 DrawerLayoutFixed 的 children，抽屉在它外面，不锁就能从边缘拉出来，
  // 页面看起来就不独立（歌手详情页是原生推栈的独立屏幕，天然不存在这个问题）。
  const isFullscreenDetail = useHideHomeHeader()
  // 样式四：侧边栏（抽屉）由底栏替代（2026-10-03，功能后续逐个接入）
  const uiLayout = useSettingValue('list.uiLayout')
  const isV4Layout = uiLayout === 'v4'
  const isFixedBottomPlayer = useSettingValue('player.isFixedBottomPlayer')
  const [bottomNavHeight, setBottomNavHeight] = useState(0)
  // 样式四底栏 tab（home/search/top/library/mine），受控于本组件以便切换页面
  const [v4Tab, setV4Tab] = useState('home')
  // 首页 tab 的双形态：默认 nav_love 显示样式四专属新首页；进入设置等 nav 页时回退旧 Header+Main
  const navActiveId = useNavActiveId()
  const showV4HomePage = v4Tab === 'home' && navActiveId === 'nav_love'

  useEffect(() => {
    // 「我的 → 插件管理」跳进设置容器（单节独占详情）后的返回：
    // 设置侧 goBack 发此事件，这里切回「我的」tab 并还原进入前的 nav 页（复用
    // 设置自身返回所用的 lastNavActiveId 约定，见 Setting/index.tsx）
    const handleSoloBack = () => {
      setV4Tab('mine')
      setNavActiveId(commonState.lastNavActiveId)
    }
    global.app_event.on('settingSoloBack', handleSoloBack)
    return () => {
      global.app_event.off('settingSoloBack', handleSoloBack)
    }
  }, [])

  useEffect(() => {
    const changeVisible = (visible: boolean) => {
      if (visible) {
        drawer.current?.openDrawer()
      } else {
        drawer.current?.closeDrawer()
      }
    }

    global.app_event.on('changeMenuVisible', changeVisible)

    return () => {
      global.app_event.off('changeMenuVisible', changeVisible)
    }
  }, [])

  const navigationView = () => <DrawerNav />
  // console.log('render drawer content')

  // ── 样式四：抽屉整体不挂载，改为底部导航栏 ──
  // 侧边栏（DrawerLayoutFixed + DrawerNav + 边缘手势）在本分支完全不存在；
  // 顶栏汉堡按钮触发的 changeMenuVisible 事件因 drawer ref 为空而自然失效。
  // 布局：Header + Main（flex 收缩，内容整体上移）+ [固定播放栏] + 底栏 + 悬浮播放栏。
  // 固定样式播放栏挂进底栏之前的流内位置（Home 根部那份在 v4 下不渲染，见 Home/index.tsx）；
  // 悬浮播放栏仍走 floatingPlayerSlot，靠 BottomNavHeightContext 抬高 bottom（见 PlayerBar）。
  // 整屏覆盖的子页面（歌单详情等）打开时与顶栏同步隐藏底栏，让详情铺满全屏。
  if (isV4Layout) {
    const navInset = isFullscreenDetail ? 0 : bottomNavHeight
    return (
      <BottomNavHeightProvider value={navInset}>
        <View style={styles.v4Container}>
          {/* 「我的」是样式四专属的全新整页（含自己的状态栏留白），不套共用顶栏。
              齿轮按钮：切回主页 tab 并把 nav 页指向设置（复用 Main 内的设置页） */}
          {v4Tab === 'mine' ? (
            <MyPage
              onOpenSettings={() => {
                setNavActiveId('nav_setting')
                setV4Tab('home')
              }}
              onOpenPlaylist={(listId) => {
                // 歌单详情跳转（收藏卡片 / 歌单管理列表共用）：进入该歌单的音乐视图。
                // 链路对齐侧边栏子菜单 handleSelect：写请求 → 切 nav_love → 发 openMyList。
                // 请求经 openMyListRequest 传递（nav_love 页 rAF 后才挂载，事件可能丢），
                // NewListUI 挂载时消费；已挂载时由事件立即消费。
                requestOpenMyList(listId)
                setNavActiveId('nav_love')
                setV4Tab('home')
                global.app_event.openMyList(listId)
              }}
            />
          ) : v4Tab === 'top' ? (
            /* 样式四专属排行榜新 UI（2026-10-03）：不走 nav_top 旧页 */
            <LeaderboardPage />
          ) : v4Tab === 'search' ? (
            /* 样式四专属搜索新 UI（2026-10-03）：不走 nav_search 旧页 */
            <SearchPage />
          ) : v4Tab === 'library' ? (
            /* 样式四专属乐库页（2026-10-03）：5 张功能卡片（本地音乐/WebDAV/OneDrive/小爱协同/Web播放器） */
            <LibraryPage />
          ) : showV4HomePage ? (
            /* 样式四专属首页（2026-10-03 雏形）：每日推荐卡 + 推荐歌单/随机歌单占位 + 平台歌单（免 CK） */
            <HomePage />
          ) : (
            <Header />
          )}
          {v4Tab === 'mine' ||
          v4Tab === 'top' ||
          v4Tab === 'search' ||
          v4Tab === 'library' ||
          showV4HomePage ? null : (
            <Main />
          )}
          {isFixedBottomPlayer ? <PlayerBar componentId={componentId} isHome /> : null}
          {isFullscreenDetail ? null : (
            <BottomNav
              activeKey={v4Tab}
              onSelect={(key) => {
                setV4Tab(key)
                // 各 tab 对应的页面切换：
                // - 首页 → nav_love（nav 体系没有「首页」id，主页默认页 = nav_love，与 common/state 初始值一致）
                // - 搜索/榜单 → 样式四专属新页（不切 nav，见 v4Tab === 'search' / 'top' 分支）
                if (key === 'home') setNavActiveId('nav_love')
              }}
              onHeightChange={setBottomNavHeight}
            />
          )}
          {floatingPlayerSlot}
        </View>
      </BottomNavHeightProvider>
    )
  }

  return (
    <DrawerLayoutFixed
      ref={drawer}
      widthPercentage={0.7}
      widthPercentageMax={MAX_WIDTH}
      visibleNavNames={[COMPONENT_IDS.home]}
      // drawerWidth={width}
      drawerPosition={drawerLayoutPosition}
      drawerLockMode={settingDetailTitle || isFullscreenDetail ? 'locked-closed' : undefined}
      renderNavigationView={navigationView}
      // 折射源：只含内容（含 Header/Main），抽屉与悬浮播放栏都在源之外
      sourceNativeId={LIQUID_GLASS_SOURCE_ID}
      overlayContent={floatingPlayerSlot}
    >
      <Header />
      <Main />
      {/* <View style={styles.container}>
      </View> */}
    </DrawerLayoutFixed>
  )
}

// const styles = createStyle({
//   container: {
//     flex: 1,
//   },
// })

const styles = {
  // 样式四容器：relative 让悬浮播放栏的 absolute bottom:0 以本容器为定位基准
  v4Container: {
    flex: 1,
    position: 'relative' as const,
  },
}

export default Content
