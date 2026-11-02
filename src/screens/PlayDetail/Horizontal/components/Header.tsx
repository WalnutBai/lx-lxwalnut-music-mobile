import { memo, useRef, useMemo, useCallback } from 'react'
import { View, StyleSheet, TouchableOpacity } from 'react-native'
import { Icon } from '@/components/common/Icon'
import { pop, navigations } from '@/navigation'
import { useTheme } from '@/store/theme/hook'
import { usePlayMusicInfo } from '@/store/player/hook'
import Text from '@/components/common/Text'
import { NAV_SHEAR_NATIVE_IDS } from '@/config/constant'
import commonState from '@/store/common/state'
import CommentBtn from './CommentBtn'
import Btn from './Btn'
import SettingPopup, { type SettingPopupType } from '../../components/SettingPopup'
import DesktopLyricBtn from './DesktopLyricBtn'
import { isOneDriveMusicInfo } from '@/core/oneDrive/utils'
import { handleShowArtistDetail } from '@/components/OnlineList/listAction'
import { useSettingValue } from '@/store/setting/hook'
import PlaybackSourceQuality from '../../components/PlaybackSourceQuality'
import { usePlayDetailProfileValue } from '../../usePlayDetailProfileValue'
import usePageScale from '../usePageScale'
import TransitionGuardView from '../../components/TransitionGuardView'

export const HEADER_HEIGHT_RAW = 42

const Title = () => {
  const theme = useTheme()
  const { s } = usePageScale()
  const isShowAlbumName = usePlayDetailProfileValue('playDetail.isShowAlbumName')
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
    const albumId = (musicInfo.meta as any)?.albumId || musicInfo.albumId
    const albumName = musicInfo.meta?.albumName || musicInfo.albumName
    const albumMid = (musicInfo.meta as any)?.albumMid || musicInfo.albumMid || albumId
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
    const albumName = musicInfo.meta?.albumName || musicInfo.albumName
    const albumId = (musicInfo.meta as any)?.albumId || musicInfo.albumId
    const showAlbum = isShowAlbumName && !!albumName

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
            <Text
              numberOfLines={1}
              style={{ fontSize: s(12) }}
              size={12}
              color={theme['c-font-label']}
            >
              {musicInfo.singer}
            </Text>
          </TouchableOpacity>
          {showAlbum ? (
            <TouchableOpacity
              style={{ flexShrink: 1 }}
              onPress={handleAlbumPress}
              disabled={
                (musicInfo.source !== 'wy' &&
                  musicInfo.source !== 'tx' &&
                  musicInfo.source !== 'kg') ||
                !albumId
              }
            >
              <Text
                numberOfLines={1}
                style={{ fontSize: s(12) }}
                size={12}
                color={theme['c-font-label']}
              >
                {` · ${albumName}`}
              </Text>
            </TouchableOpacity>
          ) : null}
        </View>
      )
    }

    return (
      <View style={styles.singerContainer}>
        <TouchableOpacity onPress={() => handleArtistPress()}>
          <Text
            style={[styles.singerText, { fontSize: s(12) }]}
            size={12}
            color={theme['c-font-label']}
          >
            {musicInfo.artists.map((artist) => artist.name).join(' / ')}
          </Text>
        </TouchableOpacity>
        {albumName ? (
          <TouchableOpacity
            style={{ flexShrink: 1 }}
            onPress={handleAlbumPress}
            disabled={
              (musicInfo.source !== 'wy' &&
                musicInfo.source !== 'tx' &&
                musicInfo.source !== 'kg') ||
              !albumId
            }
          >
            <Text
              numberOfLines={1}
              style={{ fontSize: s(12) }}
              size={12}
              color={theme['c-font-label']}
            >
              {` · ${albumName}`}
            </Text>
          </TouchableOpacity>
        ) : null}
      </View>
    )
  }, [musicInfo, theme, handleArtistPress, handleAlbumPress, isShowAlbumName])

  return (
    <View style={styles.titleContent}>
      {musicInfo ? (
        <>
          <Text numberOfLines={1} style={[styles.title, { fontSize: s(14) }]} size={14}>
            {musicInfo.name}
          </Text>
          {singerRender}
        </>
      ) : null}
    </View>
  )
}

export default memo(() => {
  const popupRef = useRef<SettingPopupType>(null)
  const playMusicInfo = usePlayMusicInfo()
  const isOneDrive = isOneDriveMusicInfo(playMusicInfo.musicInfo)
  const style = useSettingValue('playDetail.style.newUI')
  const isNewUI = style !== 'v1' && style !== false
  const theme = useTheme()
  const { s } = usePageScale()
  const headerHeight = s(HEADER_HEIGHT_RAW)
  const btnWidth = s(42)
  const back = () => {
    const compId = commonState.componentIds[commonState.componentIds.length - 1]?.id
    if (compId) void pop(compId)
  }
  const showSetting = () => {
    popupRef.current?.show()
  }
  return (
    <TransitionGuardView
      style={{ height: headerHeight }}
      nativeID={NAV_SHEAR_NATIVE_IDS.playDetail_header}
    >
      <View style={styles.container}>
        <TouchableOpacity onPress={back} style={{ ...styles.button, width: headerHeight }}>
          <Icon name="chevron-left" rawSize={s(18)} />
        </TouchableOpacity>
        <Title />
        {isNewUI ? (
          <View style={[styles.playbackInfo, { width: btnWidth * 3, gap: s(8) }]}>
            <PlaybackSourceQuality compact />
          </View>
        ) : (
          <>
            <DesktopLyricBtn />
            {isOneDrive ? null : <CommentBtn />}
            <Btn icon="slider" onPress={showSetting} />
          </>
        )}
      </View>
      <SettingPopup ref={popupRef} direction="horizontal" />
    </TransitionGuardView>
  )
})

const styles = StyleSheet.create({
  container: {
    flex: 0,
    // backgroundColor: '#ccc',
    flexDirection: 'row',
    // justifyContent: 'center',
    height: '100%',
  },
  button: {
    justifyContent: 'center',
    alignItems: 'center',
    height: '100%',
    flex: 0,
  },
  titleContent: {
    flex: 1,
    // alignItems: 'center',
    justifyContent: 'center',
  },
  title: {
    // flex: 1,
    // textAlign: 'center',
  },
  icon: {
    paddingLeft: 4,
    paddingRight: 4,
  },
  playbackInfo: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  singerContainer: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  singerText: {
    paddingTop: 2,
  },
})
