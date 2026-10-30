import { useCallback, useEffect, useRef } from 'react'
import { Dimensions, View } from 'react-native'
import { useHorizontalMode } from '@/utils/hooks'
import PageContent from '@/components/PageContent'
import PlayerBar from '@/components/player/PlayerBar'
import { setComponentId, setNavActiveId, exitApp, requestSettingDetailBack } from '@/core/common'
import { COMPONENT_IDS } from '@/config/constant'
import Horizontal from './Horizontal'
import Vertical from './Vertical'
import { isDockLayout } from './Vertical/uiLayout'
import { HOME_BG_GLASS_SOURCE_ID } from './Vertical/Content'
import { navigations } from '@/navigation'
import ArtistSelectorManager from '@/components/ArtistSelectorManager'
import settingState from '@/store/setting/state'
import { useI18n } from '@/lang'
import { BackHandler } from 'react-native'
import { toast } from '@/utils/tools'
import commonState, { type InitState as CommonState } from '@/store/common/state'
import { useBackHandler } from '@/utils/hooks/useBackHandler.ts'
import { useSettingValue } from '@/store/setting/hook'
import { useHideHomeHeader } from '@/store/common/hook'
import { getMylistBackHandler } from '@/utils/mylistBackState'
import { consumeOnlinePlaylistBack } from '@/utils/onlinePlaylistBackState'
import { setSearchText as setSearchState } from '@/core/search/search'
import WebLoginManager from '@/components/WebLoginManager.tsx'
import WyPhoneLoginManager from '@/components/WyPhoneLoginManager.tsx'
import WyRenewalManager from '@/components/WyRenewalManager.tsx'
import WyLoginChoiceManager from '@/components/WyLoginChoiceManager.tsx'
import QQLoginChoiceManager from '@/components/QQLoginChoiceManager.tsx'
import QQPhoneLoginManager from '@/components/QQPhoneLoginManager.tsx'
import QQWebLoginManager from '@/components/QQWebLoginManager.tsx'
import KgWebLoginManager from '@/components/KgWebLoginManager.tsx'
import XiaomiWebLoginManager from '@/components/XiaomiWebLoginManager.tsx'
import DownloadBall from '@/components/DownloadBall'
import ContextSearchManager from '@/components/ContextSearchManager'
import VideoPlayerManager from '@/components/VideoPlayerManager.tsx'

interface Props {
  componentId: string
}

// 在线列表组 nav id：wy/tx/kg 歌单页共用 OnlinePlaylist 一块渲染区，其页内返回桥
// （wy-playlist-page / kg-playlist-page / daily-rec 等）按组归属消费（见下方返回处理）。
const ONLINE_PLAYLIST_GROUP: ReadonlyArray<CommonState['navActiveId']> = [
  'nav_my_playlist',
  'nav_tx_playlist',
  'nav_kg_playlist',
]

export default ({ componentId }: Props) => {
  const isHorizontalMode = useHorizontalMode()
  // 整屏覆盖的子页面（歌单详情等）打开时，横屏侧栏会整条让开（见 Horizontal/index.tsx）。
  // 播放器必须同步取消「侧栏留白」，否则会偏右 68dp、左边空出一条给不存在的侧栏。
  const isFullscreenDetail = useHideHomeHeader()
  const t = useI18n()
  const lastBackPressed = useRef(0)
  const previousHorizontalModeRef = useRef(isHorizontalMode)
  const bgStyle = useSettingValue('playDetail.bgStyle')
  // 固定样式 + 横屏时，播放器由 Horizontal 渲染在侧栏右侧的内容列内（恢复 8-17 旧版挂载点），
  // 这里必须跳过，否则根部会再挂一份、侧栏被固定高度侵占压矮
  const isFixedBottomPlayer = useSettingValue('player.isFixedBottomPlayer')
  // 样式四/五：固定样式播放栏由 Vertical/Content 的 Dock 组（迷你行 + 导航行）承担，根部这份必须跳过。
  // ⚠️ 判断必须走 `dockVariant` 的 `isDockLayout`，**不许再写 `=== 'v4'`**：
  //   同一件事在 `Vertical/Content.tsx` 与 `hooks/useBottomPlayerSafePadding.ts` 已收敛到那一个函数，
  //   这里再写一份，就会出现「外壳挂了 Dock 组 + 根部又挂回旧 PlayerBar」——同一时刻两套播放面，
  //   正是 Dock 自己立的「只允许一套出现」被破坏（触发条件：样式四 + 固定底栏 + 非横屏）。
  const isDockShell = isDockLayout(useSettingValue('list.uiLayout'))
  const playerBarInContentColumn = isHorizontalMode && isFixedBottomPlayer
  // 悬浮播放栏实例：只有「悬浮样式」才需要；横屏固定布局由 Horizontal 在内容列内渲染，
  // 固定布局由下方流式挂载点渲染（两者都在这之后）
  const floatingPlayerBar =
    playerBarInContentColumn || isFixedBottomPlayer ? null : (
      <PlayerBar componentId={componentId} isHome />
    )
  const isDynamicBg = useSettingValue('theme.dynamicBg')
  const dynamicBgGlobal = useSettingValue('theme.dynamicBgGlobal')
  /*
    「动态背景应用到全局」是否生效（只取决于这两个开关，与背景风格无关）。

    ⚠️ 2026-09-19 恢复档位判定：`10908e9` 曾把 `bgStyle === 'trueGaussianGradient'`
    从这里删掉，于是首页**永远**渲染封面渐变 —— 用户选「全局模糊」时，侧栏 / 播放列表 /
    更多操作栏都已经是模糊界面，只有首页还是模糊渐变，两边对不上。
    首页必须和那几个「全局背景面」用同一档判定：模糊渐变 → 渐变链；全局模糊 → ImageBackground。
    `allowDynamicBackground` 仍只跟这两个开关走 —— 它管的是「用不用当前封面」，
    不该被档位牵连。
  */
  const dynamicBgApplied = isDynamicBg && dynamicBgGlobal
  const enableHomeGradient = dynamicBgApplied && bgStyle === 'trueGaussianGradient'

  useEffect(() => {
    const handleDimensionsChange = ({
      window,
      screen,
    }: {
      window: { width: number; height: number }
      screen: { width: number; height: number }
    }) => {}
    const subscription = Dimensions.addEventListener('change', handleDimensionsChange)
    return () => {
      subscription.remove()
    }
  }, [])

  useEffect(() => {
    if (previousHorizontalModeRef.current === isHorizontalMode) return
    previousHorizontalModeRef.current = isHorizontalMode
  }, [isHorizontalMode])

  useEffect(() => {
    setComponentId(COMPONENT_IDS.home, componentId)

    if (settingState.setting['player.startupPushPlayDetailScreen']) {
      navigations.pushPlayDetailScreen(componentId, true)
    }
    const handleGlobalSearch = (text: string) => {
      setSearchState(text)
      setNavActiveId('nav_search')
    }

    global.app_event.on('triggerSearch', handleGlobalSearch)

    return () => {
      global.app_event.off('triggerSearch', handleGlobalSearch)
    }
  }, [componentId])

  useBackHandler(
    useCallback(() => {
      if (commonState.componentIds.length > 1) return false
      // ⚠️ 页面归属判定（2026-09-27）：在线列表组的页内返回桥是全局注册表，而主页各
      // nav 页是 PagerView 常驻、不卸载的 —— 用户在在线列表打开子页后横滑到别的页，这些
      // handler 仍注册着；不加归属判定的话，任何页面按返回都会先被在线列表抢走（与
      // 「我的列表」的跨页返回串扰同款问题）。只有可见页属于在线列表组才交给它处理。
      if (ONLINE_PLAYLIST_GROUP.includes(commonState.navActiveId) && consumeOnlinePlaylistBack()) {
        return true
      }
      if (
        commonState.navActiveId === 'nav_setting' &&
        (commonState.settingDetailTitle || global.lx.settingDetailActive)
      ) {
        requestSettingDetailBack()
        return true
      }
      const mylistBack = getMylistBackHandler()

      // ⚠️ 页内返回桥必须只在「我的列表页是当前页」时消费：桥是全局单例，用户
      // 从我的列表进入页内详情（自建歌单/分类/歌单页等）后再切到其他 nav 页
      //（设置/本地音乐/播放历史等），handler 仍挂着 —— 不加页面判定的话，系统
      // 返回手势（边缘侧滑/返回键）会在别的页面上错误地把我的列表的页内详情关掉
      //（2026-09-26 用户实测：设置页侧滑一瞬间关掉自建歌单）。
      if (mylistBack && commonState.navActiveId === 'nav_love') {
        mylistBack()
        return true
      }

      if (commonState.navActiveId === 'nav_setting') return false

      if (commonState.navActiveId === 'nav_play_history') {
        setNavActiveId(commonState.lastNavActiveId)
        return true
      }

      const now = Date.now()
      if (lastBackPressed.current && now - lastBackPressed.current < 2000) {
        exitApp('System Back Double Press')
        return true
      }

      lastBackPressed.current = now
      toast(t('exit_app_tip_double_press'))
      return true
    }, [t])
  )

  return (
    <>
      <PageContent
        allowDynamicBackground={dynamicBgApplied}
        enableGradientBg={enableHomeGradient}
        // 整页背景玻璃的折射源（液态玻璃）：只在样式四 Dock 外壳下挂，
        // 其他档位的背景层渲染与改动前完全一致（`PageContent` 里是条件包一层）
        glassSourceNativeId={isDockShell ? HOME_BG_GLASS_SOURCE_ID : undefined}
      >
        <View style={styles.root}>
          {/* ⚠️ 悬浮播放栏的挂载点（2026-10-03）：竖屏下必须挂进 DrawerLayoutFixed 的悬浮插槽，
              不能留在 Home 根部 —— 根部与抽屉不同父，播放栏的 elevation 会在 GPU 合成阶段
              把自己抬到整棵内容树（含侧边栏抽屉）之上，JSX 渲染顺序改不动它。
              放进抽屉容器后三者同父：内容 → 播放栏(zIndex 50) → 抽屉遮罩(zIndex 1000)，
              即「悬浮于内容之上、压在侧边栏之下」，回到 9-28 的层序。 */}
          {isHorizontalMode ? (
            <Horizontal componentId={componentId} />
          ) : (
            <Vertical componentId={componentId} floatingPlayerSlot={floatingPlayerBar} />
          )}
          {/* 横屏没有抽屉式侧边栏（侧栏常驻在 Horizontal 内），悬浮播放栏继续挂根部 */}
          {isHorizontalMode ? floatingPlayerBar : null}
          {/* ⚠️ 不再传 landscapeSidebarHidden：横屏侧栏恒常驻（歌单详情打开时也只让开顶栏），
              播放栏必须一直为侧栏留白，否则详情打开时播放栏会滑到侧栏上方盖住它。
              固定样式 + 横屏时播放器改由 Horizontal 在内容列内渲染（见 playerBarInContentColumn）。
              固定样式播放栏在流内占位，必须在内容之后渲染以保持布局位置 */}
          {!playerBarInContentColumn && isFixedBottomPlayer && !isDockShell && (
            <PlayerBar componentId={componentId} isHome />
          )}
        </View>
      </PageContent>
      <ArtistSelectorManager />
      <WyLoginChoiceManager />
      <WyPhoneLoginManager />
      <WyRenewalManager />
      <WebLoginManager />
      <QQLoginChoiceManager />
      <QQPhoneLoginManager />
      <QQWebLoginManager />
      <KgWebLoginManager />
      <XiaomiWebLoginManager />
      <VideoPlayerManager />
      <DownloadBall />
      <ContextSearchManager />
    </>
  )
}

const styles = {
  root: {
    flex: 1,
    position: 'relative' as const,
  },
}
