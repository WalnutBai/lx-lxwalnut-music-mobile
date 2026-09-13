import { memo, useCallback, useEffect, useRef, useState } from 'react'
import { View, AppState, Dimensions } from 'react-native'
import { screenkeepAwake, screenUnkeepAwake, getCutoutLeftPx } from '@/utils/nativeModules/utils'
import StatusBar from '@/components/common/StatusBar'
import MoreBtnNew from './MoreBtn/New'
import MoreBtn from './MoreBtn'
import Header from './components/Header'
import { setComponentId } from '@/core/common'
import { COMPONENT_IDS } from '@/config/constant'
import PageContent from '@/components/PageContent'
import commonState, { type InitState as CommonState } from '@/store/common/state'

import Pic from './Pic'
// import ControlBtn from './ControlBtn'
import Lyric from './Lyric'
import Player from './Player'
import { createStyle } from '@/utils/tools'
import { marginLeftRaw } from './constant'
import { useStatusbarHeight } from '@/store/common/hook'
import { useSettingValue } from '@/store/setting/hook'
import PlayerPlaylist, { type PlayerPlaylistType } from '@/components/player/PlayerPlaylist'

const useCutoutLeft = () => {
  const [cutoutLeftDp, setCutoutLeftDp] = useState(() => {
    const screen = Dimensions.get('screen')
    const win = Dimensions.get('window')
    return Math.max(0, screen.width - win.width)
  })

  useEffect(() => {
    const update = () => {
      void getCutoutLeftPx().then((px: number) => {
        const { PixelRatio } = require('react-native')
        setCutoutLeftDp(px > 0 ? Math.round(px / PixelRatio.get()) : 0)
      })
    }
    update()
    const sub = Dimensions.addEventListener('change', update)
    return () => sub?.remove()
  }, [])

  return cutoutLeftDp
}

export default memo(({ componentId }: { componentId: string }) => {
  const statusBarHeight = useStatusbarHeight()
  const isLandscapeStretch = useSettingValue('theme.isLandscapeStretch')
  const style = useSettingValue('playDetail.style.newUI')
  const isNewUI = style === 'v2' || style === true
  const isKeepAwake = useSettingValue('playDetail.isKeepAwake')
  const rawCutoutLeft = useCutoutLeft()
  const cutoutLeft = isLandscapeStretch ? 0 : rawCutoutLeft
  const playlistRef = useRef<PlayerPlaylistType>(null)
  const handleShowPlaylist = useCallback(() => playlistRef.current?.show(), [])
  useEffect(() => {
    setComponentId(COMPONENT_IDS.playDetail, componentId)
    screenkeepAwake()
    const appstateListener = AppState.addEventListener('change', (state) => {
      switch (state) {
        case 'active':
          if (isKeepAwake || !commonState.componentIds.comment) screenkeepAwake()
          break
        case 'background':
          screenUnkeepAwake()
          break
      }
    })

    const handleComponentIdsChange = (ids: CommonState['componentIds']) => {
      if (AppState.currentState !== 'active') return
      if (isKeepAwake || !ids.comment) screenkeepAwake()
      else screenUnkeepAwake()
    }
    global.state_event.on('componentIdsUpdated', handleComponentIdsChange)

    return () => {
      global.state_event.off('componentIdsUpdated', handleComponentIdsChange)
      appstateListener.remove()
      screenUnkeepAwake()
    }
  }, [componentId, isKeepAwake])

  return (
    <PageContent allowDynamicBackground>
      <StatusBar />
      <View style={{ ...styles.container, paddingTop: statusBarHeight }}>
        <View style={{ ...styles.left, marginLeft: cutoutLeft }}>
          <Header />
          <View style={styles.leftContent}>
            {isNewUI ? <MoreBtnNew /> : <MoreBtn />}
            <Pic componentId={componentId} />
          </View>
          <Player onShowPlaylist={handleShowPlaylist} />
          {/* <View style={styles.controlBtn} nativeID="pageIndicator">
            <MoreBtn />
            <ControlBtn />
          </View> */}
        </View>
        <View style={styles.right}>
          <Lyric />
        </View>
      </View>
      <PlayerPlaylist ref={playlistRef} />
    </PageContent>
  )
})

const styles = createStyle({
  container: {
    flex: 1,
    flexDirection: 'row',
  },
  left: {
    flex: 1,
    width: '45%',
    paddingBottom: 10,
    // backgroundColor: 'rgba(0,0,0,0.1)',
  },
  leftContent: {
    flex: 1,
    marginLeft: marginLeftRaw,
    justifyContent: 'center',
    position: 'relative',
  },
  miniLyricContainer: {
    position: 'absolute',
    bottom: 20,
    left: 0,
    right: 0,
    alignItems: 'center',
  },
  right: {
    width: '55%',
    flexGrow: 0,
    flexShrink: 0,
  },
  controlBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    // backgroundColor: '#eee',
  },
})
