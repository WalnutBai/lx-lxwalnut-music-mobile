import { memo, useCallback, useEffect, useState } from 'react'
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
import { setPlaylistTitle } from '@/core/common'

type Page = 'home' | 'playlists' | 'collected' | 'liked' | 'daily' | 'newSongs' | 'topCard'

export default memo(() => {
  const playlists = useKgSubscribedPlaylists()
  const [page, setPage] = useState<Page>('home')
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

  const goHome = useCallback(() => setPage('home'), [])
  useEffect(
    () =>
      registerOnlinePlaylistBackHandler('kg-playlist-page', 10, () => {
        if (page === 'home') return false
        goHome()
        return true
      }),
    [goHome, page]
  )

  if (page === 'playlists') return <PlaylistList mode="created" />
  if (page === 'collected') return <PlaylistList mode="collected" />
  if (page === 'daily') return <KgDailyRec />
  if (page === 'newSongs') return <RecSongs type="everyday" />
  if (page === 'topCard') return <KgTopCard />

  const createdPlaylists = playlists.filter((item) => !item.isCollected)
  const favorites = createdPlaylists[0]
  const otherCount = Math.max(createdPlaylists.length - (favorites ? 1 : 0), 0)
  const favoritesInfo = favorites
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
    : null

  if (page === 'liked') {
    return favoritesInfo ? (
      <SonglistDetail info={favoritesInfo} onBack={goHome} initialScrollToInfo={null} />
    ) : null
  }

  return (
    <View style={styles.container}>
      <PlatformSwitcher active="kg" subtitle="酷狗音乐空间" />
      <ScrollView contentContainerStyle={styles.grid} showsVerticalScrollIndicator={false}>
        <OnlinePlaylistCard
          icon="calendar"
          title="每日推荐"
          count="每日更新"
          onPress={() => setPage('daily')}
        />
        <OnlinePlaylistCard
          icon="music-list"
          title="新歌速递"
          count="每日更新"
          onPress={() => setPage('newSongs')}
        />
        <OnlinePlaylistCard
          icon="heartbeat"
          title="我喜欢"
          count={`${favorites?.songCount ?? 0} 首`}
          onPress={() => setPage('liked')}
        />
        <OnlinePlaylistCard
          icon="music-list"
          title="我的歌单"
          count={`${otherCount} 个`}
          onPress={() => setPage('playlists')}
        />
        <OnlinePlaylistCard
          icon="album-disc"
          title="收藏歌单"
          count={`${playlists.filter((item) => item.isCollected).length} 个`}
          subtitle="查看收藏内容"
          onPress={() => setPage('collected')}
        />
        <OnlinePlaylistCard
          icon="music-list"
          title="歌曲推荐"
          count="精选 · 怀旧 · 热门"
          subtitle="按风格选曲"
          onPress={() => setPage('topCard')}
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
    paddingBottom: 60,
  },
})
