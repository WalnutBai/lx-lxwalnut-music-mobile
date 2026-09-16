import { memo, useState, useRef, useMemo, useEffect, useCallback } from 'react'
import { View, AppState, Animated, PanResponder, TouchableOpacity, ScrollView } from 'react-native'

import Header, { HEADER_HEIGHT } from './components/Header'
import Player from './Player'
import PagerView, { type PagerViewOnPageSelectedEvent } from 'react-native-pager-view'
import Pic from './Pic'
import Lyric from './Lyric'
import SongInfo from './components/SongInfo'
import MiniLyric from '../components/MiniLyric'
import { screenkeepAwake, screenUnkeepAwake } from '@/utils/nativeModules/utils'
import { setComponentId } from '@/core/common'
import { COMPONENT_IDS } from '@/config/constant'
import commonState, { type InitState as CommonState } from '@/store/common/state'
import { createStyle } from '@/utils/tools'
import { useWindowSize } from '@/utils/hooks'
import { useSettingValue } from '@/store/setting/hook'
// 迷你歌词对齐 / 歌词页播放器开关是「四套独立配置」字段（按 样式×方向 分档），
// 必须用 usePlayDetailProfileValue，理由见该 hook 的注释。
import { usePlayDetailProfileValue } from '../usePlayDetailProfileValue'
import { playNext, playPrev } from '@/core/player/player'
import PlayerPlaylist, { type PlayerPlaylistType } from '@/components/player/PlayerPlaylist.tsx'
import { scaleSizeW } from '@/utils/pixelRatio'
import Image from '@/components/common/Image'
import Text from '@/components/common/Text'
import { Icon } from '@/components/common/Icon'
import { usePlayMusicInfo } from '@/store/player/hook'
import { useTheme } from '@/store/theme/hook'
import wyArtist from '@/utils/musicSdk/wy/artist'
import wyMusicSearch from '@/utils/musicSdk/wy/musicSearch'
import txArtist from '@/utils/musicSdk/tx/artist'
import txMusicSearch from '@/utils/musicSdk/tx/musicSearch'
import wyDailyRec from '@/utils/musicSdk/wy/dailyRec'
import wyMusicDetail from '@/utils/musicSdk/wy/musicDetail'
import txDailyRec from '@/utils/musicSdk/tx/dailyRec'
import { playOnlineList } from '@/core/list'
import kgMusicSearch from '@/utils/musicSdk/kg/musicSearch'
import {
  handleShowAlbumDetail,
  handleShowArtistDetail,
  handleShowMusicSourceDetail,
} from '@/components/OnlineList/listAction'

const StyleTwoInfoPage = ({ componentId }: { componentId: string }) => {
  const playMusicInfo = usePlayMusicInfo()
  const rawMusicInfo = playMusicInfo.musicInfo
  const musicInfo =
    rawMusicInfo && 'progress' in rawMusicInfo ? rawMusicInfo.metadata.musicInfo : rawMusicInfo
  const supported =
    musicInfo?.source === 'wy' || musicInfo?.source === 'tx' || musicInfo?.source === 'kg'
  const online = supported ? (musicInfo as LX.Music.MusicInfoOnline) : null
  const firstArtist = online?.artists?.[0]
  const artistKey = `${online?.source ?? ''}:${firstArtist?.id ?? ''}:${firstArtist?.mid ?? ''}:${online?.singer ?? ''}`
  const [artistPic, setArtistPic] = useState('')

  useEffect(() => {
    let cancelled = false
    setArtistPic('')
    if (!online)
      return () => {
        cancelled = true
      }

    const loadArtistPic = async () => {
      try {
        let pic = ''
        if (
          firstArtist?.picUrl ||
          firstArtist?.avatar ||
          firstArtist?.cover ||
          firstArtist?.singerPic
        ) {
          pic =
            firstArtist.picUrl ||
            firstArtist.avatar ||
            firstArtist.cover ||
            firstArtist.singerPic ||
            ''
        } else if (online.source === 'wy' && firstArtist?.id) {
          const detail = await wyArtist.getDetail(String(firstArtist.id))
          const artist = detail?.artist || detail
          pic = artist?.avatar || artist?.picUrl || artist?.img1v1Url || artist?.cover || ''
        } else if (online.source === 'tx' && (firstArtist?.mid || firstArtist?.id)) {
          const detail = await txArtist.getDetail(String(firstArtist.mid || firstArtist.id))
          pic = detail?.artist?.picUrl || ''
        } else if (online.source === 'kg') {
          const result = await kgMusicSearch.searchSinger(online.singer, 1, 1)
          pic = result?.list?.[0]?.picUrl || ''
        } else if (online.source === 'wy') {
          const result = await wyMusicSearch.searchSinger(online.singer, 1, 1)
          pic = result?.list?.[0]?.picUrl || ''
        } else if (online.source === 'tx') {
          const result = await txMusicSearch.searchSinger(online.singer, 1, 1)
          pic = result?.list?.[0]?.picUrl || ''
        }
        if (!cancelled) setArtistPic(pic)
      } catch {
        if (!cancelled) setArtistPic('')
      }
    }
    void loadArtistPic()
    return () => {
      cancelled = true
    }
  }, [artistKey])

  const [similarSongs, setSimilarSongs] = useState<LX.Music.MusicInfoOnline[]>([])
  const [isSimilarExpanded, setIsSimilarExpanded] = useState(false)
  const theme = useTheme()
  const similarSongKey = `${online?.source ?? ''}:${online?.id ?? ''}`

  useEffect(() => {
    let cancelled = false
    setIsSimilarExpanded(false)
    setSimilarSongs([])
    if (!online || (online.source !== 'wy' && online.source !== 'tx')) {
      return () => {
        cancelled = true
      }
    }

    const loadSimilarSongs = async () => {
      try {
        let songs: LX.Music.MusicInfoOnline[] = []
        if (online.source === 'wy') {
          const rawSongs = await wyDailyRec.getSimilarSongs(online.meta.songId, 15)
          songs = await wyMusicDetail.filterList({
            songs: rawSongs ?? [],
            privileges: [],
            forceQualityDetail: true,
          })
        } else {
          const songId = online.meta.id ?? online.meta.songmid ?? online.meta.songId
          songs = songId == null ? [] : await txDailyRec.getSimilarSongs(songId, 15)
        }
        if (!cancelled) setSimilarSongs((songs ?? []).filter(Boolean).slice(0, 15))
      } catch {
        if (!cancelled) setSimilarSongs([])
      }
    }
    void loadSimilarSongs()
    return () => {
      cancelled = true
    }
  }, [similarSongKey])

  if (!online) return <View style={styles.infoPage} />

  const artists = online.artists?.length
    ? online.artists
    : online.singer
        .split(/[、,，&/]/)
        .filter(Boolean)
        .map((name) => ({ id: name, name: name.trim() }))
  const albumName = online.meta?.albumName
  const visibleSimilarSongs = isSimilarExpanded ? similarSongs : similarSongs.slice(0, 3)

  return (
    <ScrollView contentContainerStyle={styles.infoPageContent} showsVerticalScrollIndicator={false}>
      <View style={styles.infoTopRow}>
        <Text style={styles.infoTitle} numberOfLines={2}>
          {online.name}
        </Text>
      </View>
      <TouchableOpacity
        onPress={() => void handleShowMusicSourceDetail(online)}
        style={styles.infoDetailRow}
        activeOpacity={0.6}
      >
        <Text style={styles.infoDetailText}>歌曲详情</Text>
        <Icon name="chevron-right" size={12} color={theme['c-500']} />
      </TouchableOpacity>
      {online.releaseDate ? <Text style={styles.infoRelease}>{online.releaseDate}发行</Text> : null}
      <View style={styles.infoLine}>
        {artistPic ? <Image url={artistPic} style={styles.infoAvatar} /> : null}
        <Text style={styles.infoLabel}>歌手：</Text>
        <View style={styles.infoInline}>
          {artists.map((artist, index) => (
            <TouchableOpacity
              key={String(artist.id) + index}
              onPress={() => void handleShowArtistDetail(componentId, online)}
              activeOpacity={0.6}
            >
              <Text style={styles.infoValue}>
                {artist.name}
                {index < artists.length - 1 ? ' / ' : ''}
              </Text>
            </TouchableOpacity>
          ))}
        </View>
      </View>
      {albumName ? (
        <View style={styles.infoLine}>
          {online.meta?.picUrl ? (
            <Image url={online.meta.picUrl} style={styles.infoAvatar} />
          ) : null}
          <Text style={styles.infoLabel}>专辑：</Text>
          <TouchableOpacity
            disabled={!online.meta?.albumId}
            onPress={() => handleShowAlbumDetail(componentId, online)}
            activeOpacity={0.6}
            style={styles.infoAlbumItem}
          >
            <Text style={styles.infoValue}>{albumName}</Text>
          </TouchableOpacity>
        </View>
      ) : null}
      {similarSongs.length ? (
        <View style={styles.similarSection}>
          <View style={styles.similarHeader}>
            <Text style={[styles.similarTitle, { color: theme['c-font'] }]} numberOfLines={1}>
              {`听「${online.name}」的人也在听`}
            </Text>
            {similarSongs.length > 3 ? (
              <TouchableOpacity
                style={styles.similarMoreButton}
                activeOpacity={0.6}
                onPress={() => setIsSimilarExpanded((expanded) => !expanded)}
              >
                <Text style={[styles.similarMoreText, { color: theme['c-primary'] }]}>
                  {isSimilarExpanded ? '收起' : '更多'}
                </Text>
                <Icon name="chevron-right" size={14} color={theme['c-primary']} />
              </TouchableOpacity>
            ) : null}
          </View>
          {visibleSimilarSongs.map((song, index) => (
            <TouchableOpacity
              key={`${song.id}_${index}`}
              style={styles.similarRow}
              activeOpacity={0.7}
              onPress={() => void playOnlineList('style_three_similar', similarSongs, index)}
            >
              <Image url={song.meta?.picUrl} style={styles.similarRowCover} />
              <View style={styles.similarRowInfo}>
                <Text style={[styles.similarRowName, { color: theme['c-font'] }]} numberOfLines={1}>
                  {song.name}
                </Text>
                <Text
                  style={[styles.similarRowArtist, { color: theme['c-500'] }]}
                  numberOfLines={1}
                >
                  {song.singer}
                </Text>
              </View>
              <Icon name="love" size={18} color={theme['c-350']} />
            </TouchableOpacity>
          ))}
        </View>
      ) : null}
    </ScrollView>
  )
}

const LyricPage = ({ activeIndex, lyricPageIndex }: { activeIndex: number; lyricPageIndex: number }) => {
  const initedRef = useRef(false)
  const lyric = useMemo(() => <Lyric />, [])
  switch (activeIndex) {
    case lyricPageIndex:
      if (!initedRef.current) initedRef.current = true
      return lyric
    default:
      return initedRef.current ? lyric : null
  }
}

const VerticalStyleTwo = memo(({ componentId }: { componentId: string }) => {
  const playMusicInfo = usePlayMusicInfo()
  const rawMusicInfo = playMusicInfo.musicInfo
  const musicInfo =
    rawMusicInfo && 'progress' in rawMusicInfo ? rawMusicInfo.metadata.musicInfo : rawMusicInfo
  const showInfoPage =
    musicInfo?.source === 'wy' || musicInfo?.source === 'tx' || musicInfo?.source === 'kg'
  const playerPageIndex = showInfoPage ? 1 : 0
  const lyricPageIndex = showInfoPage ? 2 : 1
  useEffect(() => {
    setComponentId(COMPONENT_IDS.playDetail, componentId)
  }, [componentId])
  const [pageIndex, setPageIndex] = useState(playerPageIndex)
  const pagerViewRef = useRef<PagerView>(null)
  const showLyricRef = useRef(false)
  const playlistRef = useRef<PlayerPlaylistType>(null)
  const { height: winHeight } = useWindowSize()
  const isEnableSlideSwitchSong = useSettingValue('player.isEnableSlideSwitchSong')
  const miniLyricAlign = usePlayDetailProfileValue('playDetail.style.miniLyricAlign')
  const isShowPlayerOnLyric = usePlayDetailProfileValue('playDetail.isShowPlayerOnLyric')
  const isKeepAwake = useSettingValue('playDetail.isKeepAwake')

  useEffect(() => {
    setPageIndex(playerPageIndex)
    showLyricRef.current = false
    requestAnimationFrame(() => pagerViewRef.current?.setPage(playerPageIndex))
  }, [musicInfo?.id, playerPageIndex])
  const maxCoverHeight = useMemo(() => {
    const availableHeight = winHeight - HEADER_HEIGHT
    return Math.round(availableHeight * 0.38)
  }, [winHeight])

  const slideOffset = useRef(new Animated.Value(0)).current
  const maxSlide = winHeight * 0.5
  const slideThreshold = winHeight * 0.12
  const velocityThreshold = 800
  const isAnimating = useRef(false)

  const isEnableSlideSwitchSongRef = useRef(isEnableSlideSwitchSong)
  const pageIndexRef = useRef(pageIndex)
  useEffect(() => {
    isEnableSlideSwitchSongRef.current = isEnableSlideSwitchSong
  }, [isEnableSlideSwitchSong])
  useEffect(() => {
    pageIndexRef.current = pageIndex
  }, [pageIndex])

  const resetSlide = useCallback(() => {
    Animated.spring(slideOffset, {
      toValue: 0,
      tension: 65,
      friction: 11,
      useNativeDriver: true,
    }).start()
  }, [slideOffset])

  const animateOut = useCallback(
    (direction: 'up' | 'down') => {
      if (isAnimating.current) return
      isAnimating.current = true
      const toValue = direction === 'up' ? -winHeight : winHeight
      Animated.timing(slideOffset, {
        toValue,
        duration: 300,
        useNativeDriver: true,
      }).start(() => {
        slideOffset.setValue(0)
        isAnimating.current = false
      })
    },
    [slideOffset, winHeight]
  )

  const panResponder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => false,
        onStartShouldSetPanResponderCapture: () => false,
        onMoveShouldSetPanResponder: (_, gestureState) => {
          if (!isEnableSlideSwitchSongRef.current || pageIndexRef.current !== playerPageIndex) return false
          const { dy, dx } = gestureState
          return Math.abs(dy) > 15 && Math.abs(dy) > Math.abs(dx) * 1.2
        },
        onMoveShouldSetPanResponderCapture: (_, gestureState) => {
          if (!isEnableSlideSwitchSongRef.current || pageIndexRef.current !== playerPageIndex) return false
          const { dy, dx } = gestureState
          return Math.abs(dy) > 20 && Math.abs(dy) > Math.abs(dx) * 1.5
        },
        onPanResponderMove: (_, gestureState) => {
          const { dy } = gestureState
          const dampening = dy > 0 ? 0.6 : 0.8
          const dampedDy = dy * dampening
          const clampedDy = Math.max(-maxSlide, Math.min(maxSlide, dampedDy))
          slideOffset.setValue(clampedDy)
        },
        onPanResponderRelease: (_, gestureState) => {
          const { dy, vy } = gestureState
          const shouldPlayNext = dy < -slideThreshold || vy < -velocityThreshold / 1000
          const shouldPlayPrev = dy > slideThreshold || vy > velocityThreshold / 1000

          if (shouldPlayNext) {
            animateOut('up')
            setTimeout(() => void playNext(), 150)
          } else if (shouldPlayPrev) {
            animateOut('down')
            setTimeout(() => void playPrev(), 150)
          } else {
            resetSlide()
          }
        },
        onPanResponderTerminate: () => {
          resetSlide()
        },
        onPanResponderTerminationRequest: () => {
          return false
        },
      }),
    [maxSlide, slideThreshold, velocityThreshold, slideOffset, animateOut, resetSlide, playerPageIndex]
  )

  const slideStyle = useMemo(() => {
    const scale = slideOffset.interpolate({
      inputRange: [-maxSlide, 0, maxSlide],
      outputRange: [0.92, 1, 0.92],
    })
    const opacity = slideOffset.interpolate({
      inputRange: [-maxSlide, -maxSlide * 0.3, 0, maxSlide * 0.3, maxSlide],
      outputRange: [0.7, 0.9, 1, 0.9, 0.7],
    })
    return {
      transform: [{ translateY: slideOffset }, { scale }],
      opacity,
    }
  }, [slideOffset, maxSlide])

  const onPageSelected = ({ nativeEvent }: PagerViewOnPageSelectedEvent) => {
    setPageIndex(nativeEvent.position)
    showLyricRef.current = nativeEvent.position === lyricPageIndex
    if (isKeepAwake || showLyricRef.current) {
      screenkeepAwake()
    } else {
      screenUnkeepAwake()
    }
  }

  const handleSwitchToLyricPage = useCallback(() => {
    pagerViewRef.current?.setPage(lyricPageIndex)
  }, [lyricPageIndex])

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
  const containerPaddingH = useMemo(() => scaleSizeW(10), [])

  return (
    <>
      <Header isNewUI={true} pageIndex={pageIndex} pageCount={showInfoPage ? 3 : 2} />
      <View style={styles.container} {...panResponder.panHandlers}>
        <PagerView
          key={showInfoPage ? 'three-page' : 'two-page'}
          initialPage={playerPageIndex}
          onPageSelected={onPageSelected}
          style={styles.pagerView}
          ref={pagerViewRef}
        >
          {
            [
              ...(showInfoPage
                ? [<StyleTwoInfoPage key="info-page" componentId={componentId} />]
                : []),
              <View key="player-page" collapsable={false} style={styles.pageContainer}>
                <Animated.View
                  collapsable={false}
                  style={[styles.picPageContainerNew, slideStyle, { paddingTop: containerPaddingH }]}
                >
                  <View style={styles.picContainer}>
                    <Pic componentId={componentId} maxCoverHeight={maxCoverHeight} />
                  </View>
                  <View
                    style={[
                      styles.infoContainer,
                      { paddingHorizontal: containerPaddingH, marginTop: containerPaddingH },
                    ]}
                  >
                    <SongInfo />
                    <MiniLyric
                      onPress={handleSwitchToLyricPage}
                      style={[
                        styles.miniLyricContainerNew,
                        styles[
                          `miniLyricAlign${miniLyricAlign.charAt(0).toUpperCase() + miniLyricAlign.slice(1)}`
                        ],
                      ]}
                    />
                  </View>
                </Animated.View>
              </View>,
              <View key="lyric-page" collapsable={false}>
                <LyricPage activeIndex={pageIndex} lyricPageIndex={lyricPageIndex} />
              </View>,
            ]
          }
        </PagerView>
        {(pageIndex === playerPageIndex || (pageIndex === lyricPageIndex && isShowPlayerOnLyric)) && (
          <Player componentId={componentId} isNewUI={true} />
        )}
      </View>
      <PlayerPlaylist ref={playlistRef} />
    </>
  )
})

export default VerticalStyleTwo

const styles = createStyle({
  container: {
    flex: 1,
    flexDirection: 'column',
  },
  pagerView: {
    flex: 1,
  },
  infoPage: {
    flex: 1,
  },
  infoPageContent: {
    paddingHorizontal: 24,
    paddingTop: 18,
    paddingBottom: 32,
  },
  infoTopRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
  },
  infoDetailRow: {
    minHeight: 32,
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-end',
  },
  similarMoreButton: {
    minHeight: 32,
    flexDirection: 'row',
    alignItems: 'center',
  },
  similarMoreText: {
    fontSize: 12,
  },
  similarRow: {
    minHeight: 64,
    flexDirection: 'row',
    alignItems: 'center',
  },
  similarRowCover: {
    width: 48,
    height: 48,
    borderRadius: 6,
    marginRight: 10,
  },
  similarRowInfo: {
    flex: 1,
    justifyContent: 'center',
    minWidth: 0,
  },
  similarRowName: {
    fontSize: 15,
  },
  similarRowArtist: {
    marginTop: 3,
    fontSize: 12,
  },
  infoTitle: {
    flex: 1,
    fontSize: 22,
    fontWeight: '600',
  },
  infoDetailButton: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 32,
  },
  infoDetailText: {
    color: '#777',
    fontSize: 12,
  },
  infoRelease: {
    marginTop: 4,
    color: '#777',
    fontSize: 12,
  },
  infoLine: {
    minHeight: 42,
    flexDirection: 'row',
    alignItems: 'center',
  },
  infoLabel: {
    color: '#777',
    fontSize: 12,
  },
  infoInline: {
    flex: 1,
    flexDirection: 'row',
    flexWrap: 'wrap',
  },
  infoValue: {
    color: '#555',
    fontSize: 14,
  },
  infoAvatar: {
    width: 40,
    height: 40,
    borderRadius: 20,
    marginRight: 8,
    flexShrink: 0,
  },
  infoAlbumItem: {
    flexDirection: 'row',
    alignItems: 'center',
    flexShrink: 1,
  },
  pageContainer: {
    flex: 1,
    flexDirection: 'column',
    position: 'relative',
  },
  picPageContainerNew: {
    flex: 1,
    flexDirection: 'column',
    position: 'relative',
    overflow: 'hidden',
  },
  picContainer: {
    alignItems: 'center',
    flexShrink: 0,
  },
  infoContainer: {
    flex: 0,
    flexShrink: 0,
  },
  miniLyricContainerNew: {
    paddingHorizontal: 10,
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
  similarSection: {
    marginTop: 18,
  },
  similarHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  similarTitle: {
    fontSize: 16,
    fontWeight: '600',
  },
  similarGrid: {
    flexDirection: 'column',
  },
  similarCard: {
    width: '100%',
  },
  similarCover: {
    width: 48,
    height: 48,
  },
  similarName: {
    fontSize: 11,
  },
  similarArtist: {
    fontSize: 10,
  },
})
