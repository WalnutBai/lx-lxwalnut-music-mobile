import { memo, useCallback, useEffect, useMemo, useState } from 'react'
import { BackHandler, ScrollView, StyleSheet, View } from 'react-native'
import { useSettingValue } from '@/store/setting/hook'
import txUserApi from '@/utils/musicSdk/tx/user'
import { setPlaylistTitle } from '@/core/common'
import { type ListInfoItem } from '@/store/songlist/state'
import SonglistDetail from '../../../SonglistDetail'
import TXDailyRec from '../DailyRec/TXDailyRec'
import PlaylistList from './PlaylistList'
import PlatformSwitcher from '../PlatformSwitcher'
import OnlinePlaylistCard from '../OnlinePlaylistCard'
import { registerOnlinePlaylistBackHandler } from '@/utils/onlinePlaylistBackState'

type Page =
  | 'home'
  | 'liked'
  | 'playlists'
  | 'collected'
  | 'daily'
  | 'recommendHome'
  | 'radar'
  | 'songlist'
  | 'newsong'
  | 'guess'

export default memo(() => {
  const cookie = useSettingValue('common.tx_cookie') as string
  const [playlists, setPlaylists] = useState<any[]>([])
  const [collectedCount, setCollectedCount] = useState(0)
  const [page, setPage] = useState<Page>('home')
  useEffect(() => {
    const titles: Partial<Record<Page, string>> = {
      liked: '我喜欢',
      playlists: '我的歌单',
      collected: '收藏歌单',
      daily: '每日推荐',
      recommendHome: '主页推荐',
      radar: '雷达推荐',
      songlist: '推荐歌单',
      newsong: '推荐新歌',
      guess: '猜你喜欢',
    }
    setPlaylistTitle(titles[page] ?? null)
    return () => setPlaylistTitle(null)
  }, [page])

  useEffect(() => {
    if (!cookie) {
      setPlaylists([])
      setCollectedCount(0)
      return
    }
    let cancelled = false
    Promise.all([txUserApi.getCreatedPlaylists(), txUserApi.getFavPlaylists(1, 50)])
      .then(([created, collected]) => {
        if (cancelled) return
        setPlaylists(created)
        setCollectedCount(collected.list?.length ?? 0)
      })
      .catch(() => {
        if (cancelled) return
        setPlaylists([])
        setCollectedCount(0)
      })
    return () => {
      cancelled = true
    }
  }, [cookie])

  const goHome = useCallback(() => setPage('home'), [])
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

  if (page === 'liked') {
    return favoritesInfo ? (
      <SonglistDetail info={favoritesInfo} onBack={goHome} initialScrollToInfo={null} />
    ) : null
  }
  if (page === 'playlists')
    return <PlaylistList mode="created" hiddenPlaylistId={firstPlaylist?.id} />
  if (page === 'collected') return <PlaylistList mode="collected" />
  if (page === 'daily') return <TXDailyRec section="daily" />
  if (page === 'recommendHome') return <TXDailyRec section="home" />
  if (page === 'radar') return <TXDailyRec section="radar" />
  if (page === 'songlist') return <TXDailyRec section="songlist" />
  if (page === 'newsong') return <TXDailyRec section="newsong" />
  if (page === 'guess') return <TXDailyRec section="guess" />

  return (
    <View style={styles.container}>
      <PlatformSwitcher active="tx" subtitle="QQ音乐空间" />
      <ScrollView contentContainerStyle={styles.grid} showsVerticalScrollIndicator={false}>
        <OnlinePlaylistCard
          icon="calendar"
          title="每日推荐"
          count="每日更新"
          onPress={() => setPage('daily')}
        />
        <OnlinePlaylistCard
          icon="heartbeat"
          title="我喜欢"
          count={`${firstPlaylist?.songCount ?? 0} 首`}
          onPress={() => setPage('liked')}
        />
        <OnlinePlaylistCard
          icon="music-list"
          title="我的歌单"
          count={`${visiblePlaylists.length} 个`}
          onPress={() => setPage('playlists')}
        />
        <OnlinePlaylistCard
          icon="album-disc"
          title="收藏歌单"
          count={`${collectedCount} 个`}
          subtitle="查看收藏内容"
          onPress={() => setPage('collected')}
        />
        <OnlinePlaylistCard
          icon="music-list"
          title="主页推荐"
          subtitle="精选推荐内容"
          onPress={() => setPage('recommendHome')}
        />
        <OnlinePlaylistCard
          icon="music-list"
          title="雷达推荐"
          subtitle="根据口味推荐"
          onPress={() => setPage('radar')}
        />
        <OnlinePlaylistCard
          icon="album-disc"
          title="推荐歌单"
          subtitle="精选歌单内容"
          onPress={() => setPage('songlist')}
        />
        <OnlinePlaylistCard
          icon="music-list"
          title="推荐新歌"
          subtitle="发现最新音乐"
          onPress={() => setPage('newsong')}
        />
        <OnlinePlaylistCard
          icon="heartbeat"
          title="猜你喜欢"
          subtitle="根据你的口味推荐"
          onPress={() => setPage('guess')}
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
