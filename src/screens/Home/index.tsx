import { useCallback, useEffect, useRef } from 'react'
import { Dimensions, View } from 'react-native'
import { useHorizontalMode } from '@/utils/hooks'
import PageContent from '@/components/PageContent'
import PlayerBar from '@/components/player/PlayerBar'
import { setComponentId, setNavActiveId, exitApp, requestSettingDetailBack } from '@/core/common'
import { COMPONENT_IDS } from '@/config/constant'
import Horizontal from './Horizontal'
import Vertical from './Vertical'
import { navigations } from '@/navigation'
import ArtistSelectorManager from '@/components/ArtistSelectorManager'
import settingState from '@/store/setting/state'
import { useI18n } from '@/lang'
import { BackHandler } from 'react-native'
import { toast } from '@/utils/tools'
import commonState from '@/store/common/state'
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

export default ({ componentId }: Props) => {
  const isHorizontalMode = useHorizontalMode()
  // 整屏覆盖的子页面（歌单详情等）打开时，横屏侧栏会整条让开（见 Horizontal/index.tsx）。
  // 播放器必须同步取消「侧栏留白」，否则会偏右 68dp、左边空出一条给不存在的侧栏。
  const isFullscreenDetail = useHideHomeHeader()
  const t = useI18n()
  const lastBackPressed = useRef(0)
  const previousHorizontalModeRef = useRef(isHorizontalMode)
  const bgStyle = useSettingValue('playDetail.bgStyle')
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
    }) => {
      console.log('[OrientationTrace] Dimensions.change 触发', {
        window: `${Math.round(window.width)}x${Math.round(window.height)}`,
        screen: `${Math.round(screen.width)}x${Math.round(screen.height)}`,
        orientation: window.width >= window.height ? 'landscape' : 'portrait',
        navActiveId: commonState.navActiveId,
        uiLayout: settingState.setting['list.uiLayout'],
        reason: 'React Native 原生 Dimensions.change 事件',
      })
    }
    const subscription = Dimensions.addEventListener('change', handleDimensionsChange)
    console.log('[OrientationTrace] Dimensions监听已注册', {
      navActiveId: commonState.navActiveId,
      uiLayout: settingState.setting['list.uiLayout'],
      reason: 'Home组件挂载后注册原生方向监听',
    })
    return () => {
      subscription.remove()
      console.log('[OrientationTrace] Dimensions监听已移除', {
        navActiveId: commonState.navActiveId,
        reason: 'Home组件卸载',
      })
    }
  }, [])

  useEffect(() => {
    if (previousHorizontalModeRef.current === isHorizontalMode) return
    console.log('[OrientationTrace] Home布局状态改变', {
      previousLayout: previousHorizontalModeRef.current ? 'horizontal' : 'vertical',
      nextLayout: isHorizontalMode ? 'horizontal' : 'vertical',
      navActiveId: commonState.navActiveId,
      uiLayout: settingState.setting['list.uiLayout'],
      reason: 'useHorizontalMode状态改变',
    })
    previousHorizontalModeRef.current = isHorizontalMode
  }, [isHorizontalMode])

  useEffect(() => {
    console.log('[RotTrace] Home isFullscreenDetail 变化', {
      isFullscreenDetail,
      navActiveId: commonState.navActiveId,
    })
  }, [isFullscreenDetail])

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
      if (consumeOnlinePlaylistBack()) return true
      if (
        commonState.navActiveId === 'nav_setting' &&
        (commonState.settingDetailTitle || global.lx.settingDetailActive)
      ) {
        requestSettingDetailBack()
        return true
      }
      const mylistBack = getMylistBackHandler()

      if (mylistBack) {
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
        console.log('[AppExit] 系统返回键连续两次，主动退出')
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
      <PageContent allowDynamicBackground={dynamicBgApplied} enableGradientBg={enableHomeGradient}>
        <View style={styles.root}>
          {isHorizontalMode ? (
            <Horizontal componentId={componentId} />
          ) : (
            <Vertical componentId={componentId} />
          )}
          {/* ⚠️ 不再传 landscapeSidebarHidden：横屏侧栏恒常驻（歌单详情打开时也只让开顶栏），
              播放栏必须一直为侧栏留白，否则详情打开时播放栏会滑到侧栏上方盖住它。 */}
          <PlayerBar componentId={componentId} isHome />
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
