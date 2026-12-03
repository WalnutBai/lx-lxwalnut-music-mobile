import { setComponentId } from '@/core/common'
import { COMPONENT_IDS } from '@/config/constant'
import { memo, useState, useRef, useEffect, useCallback } from 'react'
import { View, AppState } from 'react-native'

import Header from './components/Header'
import ImmersiveLyricsButton from './components/ImmersiveLyricsButton'
import Player from './Player'
import PagerView, {
  type PagerViewOnPageSelectedEvent,
  type PagerViewOnPageScrollEvent,
  type PageScrollStateChangedNativeEvent,
} from 'react-native-pager-view'
import Pic from './Pic'
import Lyric from './Lyric'
import MiniLyric from '../components/MiniLyric'
import { screenkeepAwake, screenUnkeepAwake } from '@/utils/nativeModules/utils'
import commonState, { type InitState as CommonState } from '@/store/common/state'
import { createStyle } from '@/utils/tools'
import { useSettingValue } from '@/store/setting/hook'
import { usePlayDetailProfileValue } from '../usePlayDetailProfileValue'
import { useStatusbarHeight } from '@/store/common/hook'
import { lyricMaskProgressFromScroll, setLyricMaskFadeProgress } from '../lyricMaskFade'
import { immersiveCoverFadeFromScroll, setImmersiveCoverFadeProgress } from '../immersiveCoverFade'
import { setPortraitLyricImmersive } from '../immersiveState'
import PlayerPlaylist, { type PlayerPlaylistType } from '@/components/player/PlayerPlaylist.tsx'

const VerticalStyleOne = memo(({ componentId }: { componentId: string }) => {
  useEffect(() => {
    setComponentId(COMPONENT_IDS.playDetail, componentId)
  }, [componentId])
  const [pageIndex, setPageIndex] = useState(0)
  const [lyricImmersive, setLyricImmersive] = useState(false)
  const isLyricPage = pageIndex === 1
  const immersive = isLyricPage && lyricImmersive
  const statusBarHeight = useStatusbarHeight()
  const toggleLyricImmersive = useCallback(() => setLyricImmersive(value => !value), [])
  // 同步沉浸状态给 PlayDetail/index：沉浸时去掉 foliaBackground 取色层
  useEffect(() => {
    setPortraitLyricImmersive(immersive)
  }, [immersive])
  useEffect(
    () => () => {
      setPortraitLyricImmersive(false)
    },
    []
  )
  const pagerViewRef = useRef<PagerView>(null)
  const showLyricRef = useRef(false)
  const isScrollingRef = useRef(false)
  const pageIndexRef = useRef(0)
  const playlistRef = useRef<PlayerPlaylistType>(null)
  const miniLyricAlign = usePlayDetailProfileValue('playDetail.style.miniLyricAlign')
  const isShowPlayerOnLyric = usePlayDetailProfileValue('playDetail.isShowPlayerOnLyric')
  const isKeepAwake = useSettingValue('playDetail.isKeepAwake')
  const keepFoliaPage = useSettingValue('playDetail.foliaMode') !== 'native'

  const onPageSelected = ({ nativeEvent }: PagerViewOnPageSelectedEvent) => {
    pageIndexRef.current = nativeEvent.position
    setPageIndex(nativeEvent.position)
    showLyricRef.current = nativeEvent.position === 1
    if (isKeepAwake || showLyricRef.current) {
      screenkeepAwake()
    } else {
      screenUnkeepAwake()
    }
  }
  const onPageScroll = ({ nativeEvent }: PagerViewOnPageScrollEvent) => {
    setLyricMaskFadeProgress(
      lyricMaskProgressFromScroll(nativeEvent.position, nativeEvent.offset, 1)
    )
    setImmersiveCoverFadeProgress(
      immersiveCoverFadeFromScroll(nativeEvent.position, nativeEvent.offset, 0)
    )
  }
  const onPageScrollStateChanged = ({ nativeEvent }: PageScrollStateChangedNativeEvent) => {
    const scrolling = nativeEvent.pageScrollState !== 'idle'
    isScrollingRef.current = scrolling
    if (scrolling) return
    setLyricMaskFadeProgress(pageIndexRef.current === 1 ? 1 : 0)
    setImmersiveCoverFadeProgress(pageIndexRef.current === 1 ? 1 : 0)
  }
  useEffect(() => {
    if (isScrollingRef.current) return
    setLyricMaskFadeProgress(pageIndex === 1 ? 1 : 0)
    setImmersiveCoverFadeProgress(pageIndex === 1 ? 1 : 0)
  }, [pageIndex])
  useEffect(
    () => () => {
      setLyricMaskFadeProgress(0)
      setImmersiveCoverFadeProgress(0)
    },
    []
  )

  const handleSwitchToLyricPage = useCallback(() => {
    pagerViewRef.current?.setPage(1)
  }, [])

  const handleShowPlaylist = useCallback(() => {
    playlistRef.current?.show()
  }, [])

  useEffect(() => {
    if (AppState.currentState === 'active' && !commonState.componentIds.comment) {
      if (isKeepAwake || showLyricRef.current) screenkeepAwake()
      else screenUnkeepAwake()
    }

    const appstateListener = AppState.addEventListener('change', (state) => {
      switch (state) {
        case 'active':
          if ((isKeepAwake || showLyricRef.current) && !commonState.componentIds.comment) {
            screenkeepAwake()
          }
          break
        case 'background':
          screenUnkeepAwake()
          break
      }
    })

    const handleComponentIdsChange = (ids: CommonState['componentIds']) => {
      if (ids.comment) screenUnkeepAwake()
      else if (AppState.currentState === 'active' && (isKeepAwake || showLyricRef.current)) {
        screenkeepAwake()
      }
    }

    global.state_event.on('componentIdsUpdated', handleComponentIdsChange)
    global.app_event.on('switchToLyricPage', handleSwitchToLyricPage)
    global.app_event.on('showPlaylist', handleShowPlaylist)

    return () => {
      global.state_event.off('componentIdsUpdated', handleComponentIdsChange)
      global.app_event.off('switchToLyricPage', handleSwitchToLyricPage)
      global.app_event.off('showPlaylist', handleShowPlaylist)
      appstateListener.remove()
      screenUnkeepAwake()
    }
  }, [isKeepAwake, handleSwitchToLyricPage, handleShowPlaylist])
  return (
    <>
      {immersive ? <View style={{ height: statusBarHeight }} /> : <Header isNewUI={false} pageIndex={pageIndex} />}
      <View style={styles.container}>
        <View style={styles.pagerView}>
          <PagerView
            offscreenPageLimit={keepFoliaPage ? 1 : undefined}
            onPageScroll={onPageScroll}
            onPageScrollStateChanged={onPageScrollStateChanged}
            onPageSelected={onPageSelected}
            style={styles.pagerView}
            ref={pagerViewRef}
          >
            <View collapsable={false} style={styles.pageContainer}>
              <View collapsable={false} style={styles.picPageContainerOld}>
                <Pic componentId={componentId} />
                <MiniLyric
                  onPress={handleSwitchToLyricPage}
                  labelPrefix="页内"
                  style={[
                    styles.miniLyricContainer,
                    styles[
                      `miniLyricAlign${miniLyricAlign.charAt(0).toUpperCase() + miniLyricAlign.slice(1)}`
                    ],
                  ]}
                />
              </View>
            </View>
            <View collapsable={false}>
              <Lyric active={isLyricPage} immersive={immersive} />
            </View>
          </PagerView>
          <ImmersiveLyricsButton visible={isLyricPage} immersive={immersive} onToggle={toggleLyricImmersive} />
        </View>
        {(pageIndex === 0 || (isLyricPage && isShowPlayerOnLyric && !immersive)) && (
          <Player componentId={componentId} isNewUI={false} />
        )}
      </View>
      <PlayerPlaylist ref={playlistRef} />
    </>
  )
})

export default VerticalStyleOne

const styles = createStyle({
  container: {
    flex: 1,
    flexDirection: 'column',
  },
  pagerView: {
    flex: 1,
  },
  pageContainer: {
    flex: 1,
    position: 'relative',
  },
  picPageContainerOld: {
    flex: 1,
    justifyContent: 'center',
    position: 'relative',
  },
  miniLyricContainer: {
    position: 'absolute',
    bottom: '6%',
    left: 0,
    right: 0,
  },
  miniLyricAlignLeft: {
    alignItems: 'flex-start',
  },
  miniLyricAlignCenter: {
    alignItems: 'center',
  },
  miniLyricAlignRight: {
    alignItems: 'flex-end',
  },
})
