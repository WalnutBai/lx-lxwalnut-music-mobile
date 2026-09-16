import { setComponentId } from '@/core/common'
import { COMPONENT_IDS } from '@/config/constant'
import { memo, useState, useRef, useMemo, useEffect, useCallback } from 'react'
import { View, AppState, Animated } from 'react-native'

import Header from './components/Header'
import Player from './Player'
import PagerView, { type PagerViewOnPageSelectedEvent } from 'react-native-pager-view'
import Pic from './Pic'
import Lyric from './Lyric'
import MiniLyric from '../components/MiniLyric'
import { screenkeepAwake, screenUnkeepAwake } from '@/utils/nativeModules/utils'
import commonState, { type InitState as CommonState } from '@/store/common/state'
import { createStyle } from '@/utils/tools'
import { useSettingValue } from '@/store/setting/hook'
// 迷你歌词对齐 / 歌词页播放器开关是「四套独立配置」字段（按 样式×方向 分档），
// 必须用 usePlayDetailProfileValue，理由见该 hook 的注释。
import { usePlayDetailProfileValue } from '../usePlayDetailProfileValue'
import PlayerPlaylist, { type PlayerPlaylistType } from '@/components/player/PlayerPlaylist.tsx'

const LyricPage = ({ activeIndex }: { activeIndex: number }) => {
  const initedRef = useRef(false)
  const lyric = useMemo(() => <Lyric />, [])
  switch (activeIndex) {
    case 1:
      if (!initedRef.current) initedRef.current = true
      return lyric
    default:
      return initedRef.current ? lyric : null
  }
}

const VerticalStyleOne = memo(({ componentId }: { componentId: string }) => {
  useEffect(() => {
    setComponentId(COMPONENT_IDS.playDetail, componentId)
  }, [componentId])
  const [pageIndex, setPageIndex] = useState(0)
  const pagerViewRef = useRef<PagerView>(null)
  const showLyricRef = useRef(false)
  const playlistRef = useRef<PlayerPlaylistType>(null)
  const miniLyricAlign = usePlayDetailProfileValue('playDetail.style.miniLyricAlign')
  const isShowPlayerOnLyric = usePlayDetailProfileValue('playDetail.isShowPlayerOnLyric')
  const isKeepAwake = useSettingValue('playDetail.isKeepAwake')

  const onPageSelected = ({ nativeEvent }: PagerViewOnPageSelectedEvent) => {
    setPageIndex(nativeEvent.position)
    showLyricRef.current = nativeEvent.position === 1
    if (isKeepAwake || showLyricRef.current) {
      screenkeepAwake()
    } else {
      screenUnkeepAwake()
    }
  }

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
      <Header isNewUI={false} pageIndex={pageIndex} />
      <View style={styles.container}>
        <PagerView onPageSelected={onPageSelected} style={styles.pagerView} ref={pagerViewRef}>
          <View collapsable={false} style={styles.pageContainer}>
            <Animated.View collapsable={false} style={styles.picPageContainerOld}>
              <Pic componentId={componentId} />
              <MiniLyric
                onPress={handleSwitchToLyricPage}
                style={[
                  styles.miniLyricContainer,
                  styles[
                    `miniLyricAlign${miniLyricAlign.charAt(0).toUpperCase() + miniLyricAlign.slice(1)}`
                  ],
                ]}
              />
            </Animated.View>
          </View>
          <View collapsable={false}>
            <LyricPage activeIndex={pageIndex} />
          </View>
        </PagerView>
        {(pageIndex === 0 || (pageIndex === 1 && isShowPlayerOnLyric)) && (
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
