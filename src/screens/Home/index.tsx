import {useCallback, useEffect, useRef} from 'react'
import { useHorizontalMode } from '@/utils/hooks'
import PageContent from '@/components/PageContent'
import {setComponentId, setNavActiveId} from '@/core/common'
import { COMPONENT_IDS } from '@/config/constant'
import Vertical from './Vertical'
import Horizontal from './Horizontal'
import { navigations } from '@/navigation'
import ArtistSelectorManager from '@/components/ArtistSelectorManager'
import settingState from '@/store/setting/state'
import {useI18n} from "@/lang";
import {BackHandler} from "react-native";
import {toast} from "@/utils/tools.ts";
import commonState from '@/store/common/state'
import {useBackHandler} from "@/utils/hooks/useBackHandler.ts";
import {getMylistBackHandler} from "@/utils/mylistBackState";

import { setSearchText as setSearchState } from '@/core/search/search'
import WebLoginManager from "@/components/WebLoginManager.tsx";
import QQWebLoginManager from "@/components/QQWebLoginManager.tsx";
import KgWebLoginManager from "@/components/KgWebLoginManager.tsx";
import XiaomiWebLoginManager from "@/components/XiaomiWebLoginManager.tsx";
import DownloadBall from "@/components/DownloadBall";
import VideoPlayerManager from "@/components/VideoPlayerManager.tsx";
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
      const idsLen = commonState.componentIds.length
      const navId = commonState.navActiveId
      console.log(`[Home][BackHandler] onBackPress fired | componentIds.len=${idsLen} | navActiveId=${navId}`)

      // 若有其他屏幕在栈顶（如 PlayDetail），优先交给 RNN 默认 pop 行为
      // 必须放在 mylistBack 检查之前，否则当 NewListUI 列表详情打开时进入 PlayDetail，
      // mylistBack 会关闭被盖住的列表详情并拦截返回，导致需要按两次才能退出 PlayDetail
      if (commonState.componentIds.length > 1) {
        console.log(`[Home][BackHandler] -> componentIds.length > 1，return false（交给 RN 导航 pop）`)
        return false;
      }

      // 检查 NewListUI 的全局返回 handler（解决 BackHandler LIFO 顺序被破坏的问题）
      const mylistBack = getMylistBackHandler()
      if (mylistBack) {
        console.log(`[Home][BackHandler] -> 检测到 NewListUI 详情页激活，调用 mylistBack，return true`)
        mylistBack()
        return true
      }

      if (commonState.navActiveId === 'nav_setting') {
        console.log(`[Home][BackHandler] -> nav_setting，return false（交给设置页 handler）`)
        return false
      }

      if (commonState.navActiveId === 'nav_play_history') {
        console.log(`[Home][BackHandler] -> nav_play_history，返回上一个 nav，return true`)
        setNavActiveId(commonState.lastNavActiveId)
        return true
      }

      const now = Date.now()
      if (lastBackPressed.current && now - lastBackPressed.current < 2000) {
        console.log(`[Home][BackHandler] -> 2秒内二次按返回，调用 exitApp()，return true`)
        BackHandler.exitApp()
        return true
      }

      lastBackPressed.current = now
      console.log(`[Home][BackHandler] -> 首次按返回，toast"再按一次退出"，return true`)
      toast(t('exit_app_tip_double_press'))
      return true
    }, [t])
  )

  return (
    <>
      <PageContent>{isHorizontalMode ? <Horizontal componentId={componentId} /> : <Vertical componentId={componentId} />}</PageContent>
      <ArtistSelectorManager />
      <WebLoginManager />
      <QQWebLoginManager />
      <KgWebLoginManager />
      <XiaomiWebLoginManager />
      <VideoPlayerManager />
      <DownloadBall />
    </>
  )}
