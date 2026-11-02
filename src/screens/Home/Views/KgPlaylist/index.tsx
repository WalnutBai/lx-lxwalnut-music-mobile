import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { BackHandler, ScrollView, StyleSheet, View } from 'react-native'
import { useKgSubscribedPlaylists } from '@/store/user/hook'
import KgDailyRec from '../KgDailyRec'
import RecSongs from '../KgDailyRec/RecSongs'
import KgTopCard from '../KgTopCard'
import SonglistDetail from '../../../SonglistDetail'
import PlaylistList from './PlaylistList'
import PlatformSwitcher from '../PlatformSwitcher'
import OnlinePlaylistCard from '../OnlinePlaylistCard'
import { registerOnlinePlaylistBackHandler } from '@/utils/onlinePlaylistBackState'
import { useBottomPlayerSafePadding } from '@/hooks/useBottomPlayerSafePadding'
import { setPlaylistTitle } from '@/core/common'
import { peekJumpIntent, clearJumpIntent, getPlayingMusicInfo } from '@/core/jumpIntent'

type Page = 'home' | 'playlists' | 'collected' | 'liked' | 'daily' | 'newSongs' | 'topCard'

const REC_SECTION_TO_PAGE: Partial<Record<string, Page>> = {
  recommend: 'daily',
  everyday: 'newSongs',
}

export default memo(() => {
  const playlists = useKgSubscribedPlaylists()
  const bottomSafePadding = useBottomPlayerSafePadding()
  const [page, setPage] = useState<Page>('home')
  const [jumpScrollInfo, setJumpScrollInfo] = useState<LX.Music.MusicInfoOnline | null>(null)

  const pageRef = useRef<Page>(page)
  pageRef.current = page

  const createdPlaylists = useMemo(() => playlists.filter((item) => !item.isCollected), [playlists])
  const favorites = createdPlaylists[0]
  const favoritesInfo = useMemo(
    () =>
      favorites
        ? {
            id: String(favorites.id),
            listid: favorites.listid,
            name: favorites.name,
            author: '',
            img: favorites.cover,
            play_count: 0,
            desc: favorites.desc,
            source: 'kg' as const,
            userId: '',
            total: favorites.songCount,
            isFavorites: true,
          }
        : null,
    [favorites]
  )
  const favoritesRef = useRef(favoritesInfo)
  favoritesRef.current = favoritesInfo

  const otherCount = Math.max(createdPlaylists.length - (favorites ? 1 : 0), 0)

  useEffect(() => {
    const titles: Partial<Record<Page, string>> = {
      playlists: '我的歌单',
      collected: '收藏歌单',
      liked: '我喜欢',
      daily: '每日推荐',
      newSongs: '新歌速递',
      topCard: '歌曲推荐',
    }
    setPlaylistTitle(titles[page] ?? null)
    return () => setPlaylistTitle(null)
  }, [page])

  const goHome = useCallback(() => {
    clearJumpIntent()
    setJumpScrollInfo(null)
    setPage('home')
  }, [])

  const handleJumpPosition = useCallback(() => {
    const intent = peekJumpIntent()
    if (!intent || intent.source !== 'kg') return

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

    if (intent.kind === 'topCard') {
      go('topCard', null, true)
      return
    }

    if (intent.kind === 'songlist') {
      const targetId = String(intent.id ?? '')
      const fav = favoritesRef.current
      const isFavorites =
        !!targetId &&
        !!fav &&
        (String(fav.id) === targetId || String(fav.listid) === targetId)
      if (isFavorites) {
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
      registerOnlinePlaylistBackHandler('kg-playlist-page', 10, () => {
        if (page === 'home') return false
        goHome()
        return true
      }),
    [goHome, page]
  )

  const goPage = useCallback((next: Page) => {
    clearJumpIntent()
    setJumpScrollInfo(null)
    setPage(next)
  }, [])

  if (page === 'playlists') return <PlaylistList mode="created" />
  if (page === 'collected') return <PlaylistList mode="collected" />
  if (page === 'daily') return <KgDailyRec initialScrollToInfo={jumpScrollInfo} />
  if (page === 'newSongs')
    return <RecSongs type="everyday" initialScrollToInfo={jumpScrollInfo} />
  if (page === 'topCard') return <KgTopCard />

  if (page === 'liked') {
    return favoritesInfo ? (
      <SonglistDetail info={favoritesInfo} onBack={goHome} initialScrollToInfo={jumpScrollInfo} />
    ) : null
  }

  return (
    <View style={styles.container}>
      <PlatformSwitcher active="kg" subtitle="酷狗音乐空间" />
      <ScrollView contentContainerStyle={[styles.grid, { paddingBottom: bottomSafePadding }]} showsVerticalScrollIndicator={false}>
        <OnlinePlaylistCard
          icon="calendar"
          title="每日推荐"
          count="每日更新"
          onPress={() => goPage('daily')}
        />
        <OnlinePlaylistCard
          icon="heartbeat"
          title="我喜欢"
          count={`${favorites?.songCount ?? 0} 首`}
          onPress={() => goPage('liked')}
        />
        <OnlinePlaylistCard
          icon="music-list"
          title="我的歌单"
          count={`${otherCount} 个`}
          onPress={() => goPage('playlists')}
        />
        <OnlinePlaylistCard
          icon="album-disc"
          title="收藏歌单"
          count={`${playlists.filter((item) => item.isCollected).length} 个`}
          onPress={() => goPage('collected')}
        />
        <OnlinePlaylistCard
          icon="music-list"
          title="新歌速递"
          count="每日更新"
          onPress={() => goPage('newSongs')}
        />
        <OnlinePlaylistCard
          icon="music-list"
          title="歌曲推荐"
          count="精选 · 怀旧 · 热门"
          onPress={() => goPage('topCard')}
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
