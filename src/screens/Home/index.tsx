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
  const t = useI18n()
  const lastBackPressed = useRef(0)
  const previousHorizontalModeRef = useRef(isHorizontalMode)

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
      <PageContent>
        <View style={styles.root}>
          {isHorizontalMode ? (
            <Horizontal componentId={componentId} />
          ) : (
            <Vertical componentId={componentId} />
          )}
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
