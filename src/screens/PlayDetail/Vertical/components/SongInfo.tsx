import { memo, useCallback } from 'react'
import { View, TouchableOpacity } from 'react-native'
import { usePlayMusicInfo } from '@/store/player/hook'
import { useTheme } from '@/store/theme/hook'
import { navigations } from '@/navigation'
import commonState from '@/store/common/state'
import { createStyle, toast, clipboardWriteText } from '@/utils/tools'
import Text from '@/components/common/Text'
import { Icon } from '@/components/common/Icon'
import {
  handleLikeMusic,
  handleTxLikeMusic,
  handleKgLikeMusic,
  handleShowArtistDetail,
} from '@/components/OnlineList/listAction'
import playerState from '@/store/player/state'
import { useIsWyLiked, useIsTxLiked, useIsKgLiked } from '@/store/user/hook'
import { useWindowSize } from '@/utils/hooks'
import { usePlayDetailProfileValue } from '../../usePlayDetailProfileValue'

export default memo(() => {
  const playMusicInfo = usePlayMusicInfo()
  const theme = useTheme()
  const { height: winHeight } = useWindowSize()
  const isSmallWindow = winHeight < 700
  // 「显示专辑」是四套独立配置字段，按当前方向档案读（详见 usePlayDetailProfileValue）
  const isShowAlbumName = usePlayDetailProfileValue('playDetail.isShowAlbumName')
  const musicInfo = playMusicInfo.musicInfo
    ? 'progress' in playMusicInfo.musicInfo
      ? playMusicInfo.musicInfo.metadata.musicInfo
      : playMusicInfo.musicInfo
    : null

  const handleArtistPress = (artist: { id: string | number; mid?: string; name: string }) => {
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
  }

  const handleAlbumPress = () => {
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
  }

  const handleLikePress = useCallback(() => {
    const info = playerState.playMusicInfo.musicInfo
    if (!info) return
    const musicInfo = 'progress' in info ? info.metadata.musicInfo : info
    if (musicInfo.source === 'wy') {
      handleLikeMusic(musicInfo as LX.Music.MusicInfoOnline)
    } else if (musicInfo.source === 'tx') {
      handleTxLikeMusic(musicInfo as LX.Music.MusicInfoOnline)
    } else if (musicInfo.source === 'kg') {
      handleKgLikeMusic(musicInfo as LX.Music.MusicInfoOnline)
    }
  }, [])

  const songName = musicInfo?.name || ''
  const artistText = musicInfo?.singer || ''
  const albumName = musicInfo?.meta?.albumName || musicInfo?.albumName || ''
  const artists = musicInfo?.artists || []

  const wySongId = (musicInfo?.source === 'wy' && musicInfo.meta?.songId) || ''
  const isWyLiked = useIsWyLiked(wySongId)

  const txLikeKey = (() => {
    if (musicInfo?.source !== 'tx') return ''
    const rawSongMid =
      (musicInfo.meta as any)?.songmid || (musicInfo.meta as any)?.strMediaMid || musicInfo.id
    const songMid =
      typeof rawSongMid === 'string' && rawSongMid.startsWith('tx_')
        ? rawSongMid.slice(3)
        : rawSongMid
    const songId = (musicInfo.meta as any)?.id
    const isNumericId = songId && /^\d+$/.test(String(songId))
    return isNumericId ? String(songId) : songMid
  })()
  const isTxLiked = useIsTxLiked(txLikeKey)

  const kgSongId =
    (musicInfo?.source === 'kg' && ((musicInfo.meta as any)?.hash || musicInfo.meta?.songId)) || ''
  const isKgLiked = useIsKgLiked(kgSongId)

  const isLiked =
    musicInfo?.source === 'wy'
      ? isWyLiked
      : musicInfo?.source === 'tx'
        ? isTxLiked
        : musicInfo?.source === 'kg'
          ? isKgLiked
          : false
  const showLikeBtn =
    musicInfo?.source === 'wy' || musicInfo?.source === 'tx' || musicInfo?.source === 'kg'

  const songNameColor = theme.isDark ? theme['c-font'] : theme['c-primary']
  const secondaryColor = theme.isDark ? theme['c-font-label'] : theme['c-primary-alpha-200']

  const handleSongNamePress = useCallback(() => {
    const songInfo = `${songName} - ${artistText}`
    clipboardWriteText(songInfo)
    toast('已复制')
  }, [songName, artistText])

  return (
    <View style={[styles.container, isSmallWindow && { marginTop: 8, marginBottom: 4 }]}>
      <View style={styles.songNameRow}>
        <TouchableOpacity
          onPress={handleSongNamePress}
          activeOpacity={0.6}
          style={styles.songNameTouch}
        >
          <Text numberOfLines={1} size={28} bold color={songNameColor} style={styles.songName}>
            {songName}
          </Text>
        </TouchableOpacity>
        {showLikeBtn && (
          <TouchableOpacity onPress={handleLikePress} activeOpacity={0.6} style={styles.heartBtn}>
            <Icon
              name={isLiked ? 'love-filled' : 'love'}
              color={isLiked ? '#ff4d4f' : songNameColor}
              size={28}
            />
          </TouchableOpacity>
        )}
      </View>

      <View style={styles.artistAlbumRow}>
        {artists.length > 0 ? (
          artists.map((artist, index) => (
            <TouchableOpacity
              key={artist.id || index}
              style={styles.artistButton}
              onPress={() => handleArtistPress(artist)}
            >
              <Text style={styles.artistText} size={16} color={secondaryColor}>
                {artist.name}
                {index < artists.length - 1 ? '、' : ''}
              </Text>
            </TouchableOpacity>
          ))
        ) : (
          <TouchableOpacity
            style={styles.artistButton}
            onPress={() =>
              handleShowArtistDetail(
                commonState.componentIds[commonState.componentIds.length - 1]?.id!,
                musicInfo
              )
            }
          >
            <Text style={styles.artistText} size={16} color={secondaryColor}>
              {artistText}
            </Text>
          </TouchableOpacity>
        )}
        {isShowAlbumName && albumName ? (
          <>
            <Text style={styles.separator} size={16} color={secondaryColor}>
              {' - '}
            </Text>
            <TouchableOpacity
              style={styles.albumButton}
              onPress={handleAlbumPress}
              disabled={
                musicInfo?.source !== 'wy' &&
                musicInfo?.source !== 'tx' &&
                musicInfo?.source !== 'kg'
              }
            >
              <Text style={styles.albumText} size={16} color={secondaryColor}>
                {albumName}
              </Text>
            </TouchableOpacity>
          </>
        ) : null}
      </View>
    </View>
  )
})

const styles = createStyle({
  container: {
    paddingHorizontal: 20,
    marginTop: 20,
    marginBottom: 10,
  },
  songNameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  songNameTouch: {
    flex: 1,
  },
  songName: {
    flexShrink: 1,
  },
  heartBtn: {
    paddingHorizontal: 5,
  },
  artistAlbumRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'baseline',
  },
  artistButton: {
    flexShrink: 1,
    maxWidth: '100%',
  },
  artistText: {
    flexShrink: 1,
  },
  separator: {},
  albumButton: {
    flexShrink: 1,
    maxWidth: '100%',
  },
  albumText: {
    flexShrink: 1,
  },
})
