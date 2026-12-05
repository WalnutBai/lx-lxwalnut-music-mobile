import { memo, useRef, useCallback, useMemo } from 'react'
import { View, StyleSheet, TouchableOpacity } from 'react-native'

import { pop, navigations } from '@/navigation'
import { useTheme } from '@/store/theme/hook'
import { usePlayMusicInfo } from '@/store/player/hook'

import Text from '@/components/common/Text'
import { scaleSizeH } from '@/utils/pixelRatio'
import { HEADER_HEIGHT as _HEADER_HEIGHT, NAV_SHEAR_NATIVE_IDS } from '@/config/constant'
import commonState from '@/store/common/state'
import SettingPopup, { type SettingPopupType } from '../../components/SettingPopup'
import { useStatusbarHeight } from '@/store/common/hook'
import Btn, { ImmersiveEntryButton } from './Btn'
import Marquee from './Marquee'
import StatusBar from '@/components/common/StatusBar'
import { handleShowArtistDetail } from '@/components/OnlineList/listAction'
import HeaderNew from './HeaderNew'
import TransitionGuardView from '../../components/TransitionGuardView'
import { usePlayDetailProfileValue } from '../../usePlayDetailProfileValue'

export const HEADER_HEIGHT = scaleSizeH(_HEADER_HEIGHT)

const Title = () => {
  const theme = useTheme()
  const playMusicInfo = usePlayMusicInfo()
  const musicInfo = playMusicInfo.musicInfo
    ? 'progress' in playMusicInfo.musicInfo
      ? playMusicInfo.musicInfo.metadata.musicInfo
      : playMusicInfo.musicInfo
    : null

  const handleArtistPress = useCallback(() => {
    if (
      !musicInfo ||
      (musicInfo.source !== 'wy' && musicInfo.source !== 'tx' && musicInfo.source !== 'kg')
    )
      return
    void handleShowArtistDetail(
      commonState.componentIds[commonState.componentIds.length - 1]?.id!,
      musicInfo,
      undefined,
      { forceSelector: true }
    )
  }, [musicInfo])

  const handleAlbumPress = useCallback(() => {
    if (!musicInfo) return
    if (musicInfo.source !== 'wy' && musicInfo.source !== 'tx' && musicInfo.source !== 'kg') return
    const albumId = (musicInfo.meta as any)?.albumId || (musicInfo as any).albumId
    const albumName = musicInfo.meta?.albumName || (musicInfo as any).albumName
    const albumMid = (musicInfo.meta as any)?.albumMid || (musicInfo as any).albumMid || albumId
    if (!albumId || !albumName) return
    if (musicInfo.source === 'tx') {
      navigations.pushAlbumDetailScreen(
        commonState.componentIds[commonState.componentIds.length - 1]?.id!,
        { id: String(albumId), mid: albumMid, name: albumName, source: 'tx' }
      )
    } else {
      navigations.pushAlbumDetailScreen(
        commonState.componentIds[commonState.componentIds.length - 1]?.id!,
        { id: String(albumId), name: albumName, source: musicInfo.source }
      )
    }
  }, [musicInfo])

  const singerRender = useMemo(() => {
    if (!musicInfo) return null

    if (!musicInfo.artists?.length || musicInfo.source == 'local') {
      return (
        <View style={styles.singerContainer}>
          <TouchableOpacity
            onPress={() =>
              void handleShowArtistDetail(
                commonState.componentIds[commonState.componentIds.length - 1]?.id!,
                musicInfo,
                undefined,
                { forceSelector: true }
              )
            }
          >
            <Text numberOfLines={1} size={12} color={theme['c-font']}>
              {musicInfo.singer}
            </Text>
          </TouchableOpacity>
        </View>
      )
    }

    return (
      <View style={styles.singerContainer}>
        <TouchableOpacity onPress={() => handleArtistPress()}>
          <Text style={styles.singerText} size={12} color={theme['c-font']}>
            {musicInfo.artists.map((artist) => artist.name).join(' / ')}
          </Text>
        </TouchableOpacity>
      </View>
    )
  }, [musicInfo, theme, handleArtistPress])

  return (
    <View style={styles.titleContent}>
      {musicInfo ? (
        <>
          <Marquee style={styles.title} size={16}>
            {musicInfo.name}
          </Marquee>
          {singerRender}
        </>
      ) : null}
    </View>
  )
}

const HeaderOld = memo(({ onEnterImmersive }: { onEnterImmersive?: () => void }) => {
  const popupRef = useRef<SettingPopupType>(null)
  const statusBarHeight = useStatusbarHeight()
  const theme = useTheme()
  const back = () => {
    const compId = commonState.componentIds[commonState.componentIds.length - 1]?.id
    if (compId) void pop(compId)
  }
  const showSetting = () => {
    popupRef.current?.show()
  }

  return (
    <TransitionGuardView
      style={{ height: HEADER_HEIGHT + statusBarHeight, paddingTop: statusBarHeight }}
      nativeID={NAV_SHEAR_NATIVE_IDS.playDetail_header}
    >
      <StatusBar />
      <View style={styles.containerOld}>
        <Btn icon="chevron-left" onPress={back} />
        {onEnterImmersive && <ImmersiveEntryButton onPress={onEnterImmersive} />}
        <Title />
        <Btn icon="slider" onPress={showSetting} />
      </View>
      <SettingPopup ref={popupRef} direction="vertical" />
    </TransitionGuardView>
  )
})

export default memo(
  ({
    isNewUI,
    pageIndex,
    pageCount,
    onEnterImmersive,
  }: {
    isNewUI: boolean
    pageIndex?: number
    pageCount?: 2 | 3
    onEnterImmersive?: () => void
  }) => {
    return isNewUI ? (
      <HeaderNew pageIndex={pageIndex} pageCount={pageCount} onEnterImmersive={onEnterImmersive} />
    ) : (
      <HeaderOld onEnterImmersive={onEnterImmersive} />
    )
  }
)

const styles = StyleSheet.create({
  containerOld: {
    flexDirection: 'row',
    height: '100%',
  },
  titleContent: {
    flex: 1,
    paddingHorizontal: 5,
    justifyContent: 'center',
  },
  title: {},
  singerContainer: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  singerText: {
    paddingRight: 2,
  },
})
