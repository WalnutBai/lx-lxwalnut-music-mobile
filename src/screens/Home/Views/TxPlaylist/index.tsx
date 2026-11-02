import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { BackHandler, ScrollView, StyleSheet, View } from 'react-native'
import { useSettingValue } from '@/store/setting/hook'
import txUserApi from '@/utils/musicSdk/tx/user'
import { setPlaylistTitle } from '@/core/common'
import { type ListInfoItem } from '@/store/songlist/state'
import SonglistDetail from '../../../SonglistDetail'
import TXDailyRec from '../DailyRec/TXDailyRec'
import PlaylistList from './PlaylistList'
import TxSubscribedAlbums from '../TxSubscribedAlbums'
import PlatformSwitcher from '../PlatformSwitcher'
import OnlinePlaylistCard from '../OnlinePlaylistCard'
import { registerOnlinePlaylistBackHandler } from '@/utils/onlinePlaylistBackState'
import { useBottomPlayerSafePadding } from '@/hooks/useBottomPlayerSafePadding'
import { peekJumpIntent, clearJumpIntent, getPlayingMusicInfo } from '@/core/jumpIntent'

type Page =
  | 'home'
  | 'liked'
  | 'playlists'
  | 'collected'
  | 'albums'
  | 'daily'
  | 'recommendHome'
  | 'radar'
  | 'songlist'
  | 'newsong'
  | 'guess'

const REC_SECTION_TO_PAGE: Partial<Record<string, Page>> = {
  daily: 'daily',
  guess: 'guess',
  home: 'recommendHome',
  radar: 'radar',
  songlist: 'songlist',
  newsong: 'newsong',
}


export default memo(() => {
  const cookie = useSettingValue('common.tx_cookie') as string
  const bottomSafePadding = useBottomPlayerSafePadding()
  const [playlists, setPlaylists] = useState<any[]>([])
  const [collectedPlaylists, setCollectedPlaylists] = useState<any[]>([])
  const [collectedCount, setCollectedCount] = useState(0)
  const [albumCount, setAlbumCount] = useState(0)
  const [page, setPage] = useState<Page>('home')
  const [jumpScrollInfo, setJumpScrollInfo] = useState<LX.Music.MusicInfoOnline | null>(null)

  const pageRef = useRef<Page>(page)
  pageRef.current = page
  const favoritesIdRef = useRef<string | null>(null)

  useEffect(() => {
    const titles: Partial<Record<Page, string>> = {
      liked: global.i18n.t('my_page_tab_liked'),
      playlists: global.i18n.t('my_page_card_playlists'),
      collected: global.i18n.t('collect_songlist'),
      albums: global.i18n.t('collect_album'),
      daily: global.i18n.t('my_page_card_daily'),
      recommendHome: global.i18n.t('tx_card_recommend_home'),
      radar: global.i18n.t('tx_card_radar'),
      songlist: global.i18n.t('tx_card_songlist'),
      newsong: global.i18n.t('tx_card_newsong'),
      guess: global.i18n.t('my_page_card_guess'),
    }
    setPlaylistTitle(titles[page] ?? null)
    return () => setPlaylistTitle(null)
  }, [page])

  useEffect(() => {
    if (!cookie) {
      setPlaylists([])
      setCollectedPlaylists([])
      setCollectedCount(0)
      return
    }
    let cancelled = false
    Promise.all([txUserApi.getCreatedPlaylists(), txUserApi.getFavPlaylists(1, 50)])
      .then(([created, collected]) => {
        if (cancelled) return
        setPlaylists(created)
        setCollectedPlaylists(collected.list ?? [])
        setCollectedCount(collected.list?.length ?? 0)
      })
      .catch(() => {
        if (cancelled) return
        setPlaylists([])
        setCollectedPlaylists([])
        setCollectedCount(0)
      })
    return () => {
      cancelled = true
    }
  }, [cookie])

  useEffect(() => {
    if (!cookie) {
      setAlbumCount(0)
      return
    }
    let cancelled = false
    txUserApi
      .getFavAlbums(1, 1)
      .then((res) => {
        if (cancelled) return
        setAlbumCount(res?.total ?? 0)
      })
      .catch(() => {
        if (cancelled) return
        setAlbumCount(0)
      })
    return () => {
      cancelled = true
    }
  }, [cookie])

  const goHome = useCallback(() => {
    clearJumpIntent()
    setJumpScrollInfo(null)
    setPage('home')
  }, [])

  const handleJumpPosition = useCallback(() => {
    const intent = peekJumpIntent()
    if (!intent || intent.source !== 'tx') return

    const go = (nextPage: Page, scrollInfo: LX.Music.MusicInfoOnline | null, keepIntent = false) => {
      if (pageRef.current === nextPage) {
        clearJumpIntent()
        return
      }
      setJumpScrollInfo(scrollInfo)
      setPage(nextPage)
      if (!keepIntent) clearJumpIntent()
    }

    const playingMusicInfo = getPlayingMusicInfo() as LX.Music.MusicInfoOnline | null

    if (intent.kind === 'dailyRec') {
      const nextPage = REC_SECTION_TO_PAGE[intent.section ?? '']
      if (!nextPage) {
        clearJumpIntent()
        return
      }
      go(nextPage, playingMusicInfo)
      return
    }

    if (intent.kind === 'songlist') {
      const targetId = String(intent.id ?? '')
      if (targetId && favoritesIdRef.current === targetId) {
        go('liked', playingMusicInfo)
        return
      }
      go('playlists', null, true)
      return
    }

    clearJumpIntent()
  }, [])

  useEffect(() => {
    handleJumpPosition()
    global.app_event.on('jumpListPosition', handleJumpPosition)
    return () => {
      global.app_event.off('jumpListPosition', handleJumpPosition)
    }
  }, [handleJumpPosition])

  useEffect(
    () =>
      registerOnlinePlaylistBackHandler('tx-playlist-page', 10, () => {
        if (page === 'home') return false
        goHome()
        return true
      }),
    [goHome, page]
  )

  const visiblePlaylists = useMemo(
    () =>
      playlists.filter(
        (item) =>
          !/^(猜你喜欢|猜您喜欢|每日\s*30\s*首|百万收藏|新歌推荐)/.test(
            String(item.name || '').trim()
          )
      ),
    [playlists]
  )
  const firstPlaylist = visiblePlaylists[0]
  favoritesIdRef.current = firstPlaylist ? String(firstPlaylist.id) : null
  const favoritesInfo = useMemo<ListInfoItem | null>(() => {
    if (!firstPlaylist) return null
    return {
      id: String(firstPlaylist.id),
      name: firstPlaylist.name,
      author: '',
      img: firstPlaylist.cover,
      desc: firstPlaylist.desc,
      source: 'tx',
      total: firstPlaylist.songCount,
      isFavorites: true,
    }
  }, [firstPlaylist])

  const goPage = useCallback((next: Page) => {
    clearJumpIntent()
    setJumpScrollInfo(null)
    setPage(next)
  }, [])

  if (page === 'liked') {
    return favoritesInfo ? (
      <SonglistDetail info={favoritesInfo} onBack={goHome} initialScrollToInfo={jumpScrollInfo} />
    ) : null
  }
  if (page === 'playlists')
    return <PlaylistList mode="created" hiddenPlaylistId={firstPlaylist?.id} />
  if (page === 'collected') return <PlaylistList mode="collected" />
  if (page === 'albums') return <TxSubscribedAlbums />
  if (page === 'daily') return <TXDailyRec section="daily" initialScrollToInfo={jumpScrollInfo} />
  if (page === 'recommendHome')
    return <TXDailyRec section="home" initialScrollToInfo={jumpScrollInfo} />
  if (page === 'radar') return <TXDailyRec section="radar" initialScrollToInfo={jumpScrollInfo} />
  if (page === 'songlist')
    return <TXDailyRec section="songlist" initialScrollToInfo={jumpScrollInfo} />
  if (page === 'newsong')
    return <TXDailyRec section="newsong" initialScrollToInfo={jumpScrollInfo} />
  if (page === 'guess') return <TXDailyRec section="guess" initialScrollToInfo={jumpScrollInfo} />

  return (
    <View style={styles.container}>
      <PlatformSwitcher active="tx" subtitle={global.i18n.t('tx_music_space')} />
      <ScrollView contentContainerStyle={[styles.grid, { paddingBottom: bottomSafePadding }]} showsVerticalScrollIndicator={false}>
        <OnlinePlaylistCard
          icon="calendar"
          title={global.i18n.t('my_page_card_daily')}
          count={global.i18n.t('my_page_card_daily_update')}
          onPress={() => goPage('daily')}
        />
        <OnlinePlaylistCard
          icon="heartbeat"
          title={global.i18n.t('my_page_tab_liked')}
          count={global.i18n.t('my_page_count_tracks', { num: firstPlaylist?.songCount ?? 0 })}
          onPress={() => goPage('liked')}
        />
        <OnlinePlaylistCard
          icon="music-list"
          title={global.i18n.t('my_page_card_playlists')}
          count={global.i18n.t('my_page_count_lists', { num: visiblePlaylists.length })}
          onPress={() => goPage('playlists')}
        />
        <OnlinePlaylistCard
          icon="album-disc"
          title={global.i18n.t('collect_songlist')}
          count={global.i18n.t('my_page_count_lists', { num: collectedCount })}
          onPress={() => goPage('collected')}
        />
        <OnlinePlaylistCard
          icon="album-disc"
          title={global.i18n.t('collect_album')}
          count={global.i18n.t('my_page_count_albums', { num: albumCount })}
          onPress={() => goPage('albums')}
        />
        <OnlinePlaylistCard
          icon="music-list"
          title={global.i18n.t('tx_card_recommend_home')}
          subtitle={global.i18n.t('tx_card_recommend_home_sub')}
          onPress={() => goPage('recommendHome')}
        />
        <OnlinePlaylistCard
          icon="music-list"
          title={global.i18n.t('tx_card_radar')}
          subtitle={global.i18n.t('tx_card_radar_sub')}
          onPress={() => goPage('radar')}
        />
        <OnlinePlaylistCard
          icon="album-disc"
          title={global.i18n.t('tx_card_songlist')}
          subtitle={global.i18n.t('tx_card_songlist_sub')}
          onPress={() => goPage('songlist')}
        />
        <OnlinePlaylistCard
          icon="music-list"
          title={global.i18n.t('tx_card_newsong')}
          subtitle={global.i18n.t('tx_card_newsong_sub')}
          onPress={() => goPage('newsong')}
        />
        <OnlinePlaylistCard
          icon="heartbeat"
          title={global.i18n.t('my_page_card_guess')}
          subtitle={global.i18n.t('tx_card_guess_sub')}
          onPress={() => goPage('guess')}
        />
      </ScrollView>
    </View>
  )
})

const styles = StyleSheet.create({
  container: { flex: 1, paddingHorizontal: 12 },
  titleBar: {
    height: 72,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 4,
  },
  titleMeta: { marginTop: 3 },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
  },
})
