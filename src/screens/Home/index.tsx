import { useCallback, useEffect, useRef } from 'react'
import { useHorizontalMode } from '@/utils/hooks'
import PageContent from '@/components/PageContent'
import { setComponentId, setNavActiveId } from '@/core/common'
import { COMPONENT_IDS } from '@/config/constant'
import Vertical from './Vertical'
import Horizontal from './Horizontal'
import { navigations } from '@/navigation'
import ArtistSelectorManager from '@/components/ArtistSelectorManager'
import settingState from '@/store/setting/state'
import { useI18n } from '@/lang'
import { BackHandler } from 'react-native'
import { toast } from '@/utils/tools.ts'
import commonState from '@/store/common/state'
import { useBackHandler } from '@/utils/hooks/useBackHandler.ts'
import { getMylistBackHandler } from '@/utils/mylistBackState'
import { consumeOnlinePlaylistBack } from '@/utils/onlinePlaylistBackState'
import { setSettingDetailTitle, requestSettingDetailBack } from '@/core/common'
import { setSearchText as setSearchState } from '@/core/search/search'
import WebLoginManager from '@/components/WebLoginManager.tsx'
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
      // 专辑、歌手等 RNN 原生详情在栈顶时，必须先交给原生 pop/侧滑返回。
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
        BackHandler.exitApp()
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
        {isHorizontalMode ? (
          <Horizontal componentId={componentId} />
        ) : (
          <Vertical componentId={componentId} />
        )}
      </PageContent>
      <ArtistSelectorManager />
      <WebLoginManager />
      <QQWebLoginManager />
      <KgWebLoginManager />
      <XiaomiWebLoginManager />
      <VideoPlayerManager />
      <DownloadBall />
      <ContextSearchManager />
    </>
  )
}
