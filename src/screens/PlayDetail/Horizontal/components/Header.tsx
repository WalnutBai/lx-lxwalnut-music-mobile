import { memo, useRef, useMemo, useCallback } from 'react'
import { View, StyleSheet, TouchableOpacity, ScrollView } from 'react-native'
import { Icon } from '@/components/common/Icon'
import { pop, navigations } from '@/navigation'
import { useTheme } from '@/store/theme/hook'
import { usePlayMusicInfo } from '@/store/player/hook'
import Text from '@/components/common/Text'
import { scaleSizeH } from '@/utils/pixelRatio'
import { HEADER_HEIGHT as _HEADER_HEIGHT, NAV_SHEAR_NATIVE_IDS } from '@/config/constant'
import commonState from '@/store/common/state'
import CommentBtn from './CommentBtn'
import Btn from './Btn'
import SettingPopup, { type SettingPopupType } from '../../components/SettingPopup'
import DesktopLyricBtn from './DesktopLyricBtn'
import { BTN_WIDTH } from './Btn'
import { isOneDriveMusicInfo } from '@/core/oneDrive/utils'
import { handleShowArtistDetail } from '@/components/OnlineList/listAction'
import { useSettingValue } from '@/store/setting/hook'
import PlaybackSourceQuality from '../../components/PlaybackSourceQuality'
import { usePlayDetailProfileValue } from '../../usePlayDetailProfileValue'
// 转场元素容器：RNN 会把带这个 nativeID 的 view 摘到窗口级 overlay 做入场动画，
// 期间按下其内部按钮会让 RN 测量到「不在任何 ReactRootView 内」的视图而崩进程。
import TransitionGuardView from '../../components/TransitionGuardView'

export const HEADER_HEIGHT = scaleSizeH(_HEADER_HEIGHT)

const Title = () => {
  const theme = useTheme()
  // 「显示专辑」是四套独立配置字段，按当前方向档案读（详见 usePlayDetailProfileValue）
  const isShowAlbumName = usePlayDetailProfileValue('playDetail.isShowAlbumName')
  const playMusicInfo = usePlayMusicInfo()
  const musicInfo = playMusicInfo.musicInfo
    ? 'progress' in playMusicInfo.musicInfo
      ? playMusicInfo.musicInfo.metadata.musicInfo
      : playMusicInfo.musicInfo
    : null

  const handleArtistPress = useCallback(
    (artist: { id: string | number; mid?: string; name: string }) => {
      if (
        !musicInfo ||
        (musicInfo.source !== 'wy' && musicInfo.source !== 'tx' && musicInfo.source !== 'kg')
      )
        return
      if (!artist.id || artist.id === 0) {
        handleShowArtistDetail(
          commonState.componentIds[commonState.componentIds.length - 1]?.id!,
          musicInfo,
          artist
        )
        return
      }
      navigations.pushArtistDetailScreen(
        commonState.componentIds[commonState.componentIds.length - 1]?.id!,
        { id: String(artist.id), mid: artist.mid, name: artist.name, source: musicInfo.source }
      )
    },
    [musicInfo]
  )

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
              handleShowArtistDetail(
                commonState.componentIds[commonState.componentIds.length - 1]?.id!,
                musicInfo
              )
            }
          >
            <Text numberOfLines={1} size={12} color={theme['c-font-label']}>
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
              <Text numberOfLines={1} size={12} color={theme['c-font-label']}>
                {` · ${albumName}`}
              </Text>
            </TouchableOpacity>
          ) : null}
        </View>
      )
    }

    return (
      <View style={styles.singerContainer}>
        {musicInfo.artists.map((artist, index) => (
          <TouchableOpacity key={artist.id || index} onPress={() => handleArtistPress(artist)}>
            <Text style={styles.singerText} size={12} color={theme['c-font-label']}>
              {artist.name}
              {(musicInfo.artists?.length ?? 0) > 0 && index < (musicInfo.artists?.length ?? 0) - 1
                ? ' / '
                : ''}
            </Text>
          </TouchableOpacity>
        ))}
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
            <Text numberOfLines={1} size={12} color={theme['c-font-label']}>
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
          <Text numberOfLines={1} style={styles.title} size={14}>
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
  const back = () => {
    const compId = commonState.componentIds[commonState.componentIds.length - 1]?.id
    if (compId) void pop(compId)
  }
  const showSetting = () => {
    popupRef.current?.show()
  }
  return (
    <TransitionGuardView
      style={{ height: HEADER_HEIGHT }}
      nativeID={NAV_SHEAR_NATIVE_IDS.playDetail_header}
    >
      <View style={styles.container}>
        <TouchableOpacity onPress={back} style={{ ...styles.button, width: HEADER_HEIGHT }}>
          <Icon name="chevron-left" size={18} />
        </TouchableOpacity>
        <Title />
        {isNewUI ? (
          <View style={[styles.playbackInfo, { width: BTN_WIDTH * 3 }]}>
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
