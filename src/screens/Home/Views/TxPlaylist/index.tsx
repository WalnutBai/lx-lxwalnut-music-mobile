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

/** 跳转意图里的 `section`（= listId 后缀）→ 本页的 Page */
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
  // 长按播放器定位：需要滚到目标歌曲时把歌曲信息交给子列表
  const [jumpScrollInfo, setJumpScrollInfo] = useState<LX.Music.MusicInfoOnline | null>(null)

  const pageRef = useRef<Page>(page)
  pageRef.current = page
  const favoritesIdRef = useRef<string | null>(null)

  useEffect(() => {
    const titles: Partial<Record<Page, string>> = {
      liked: '我喜欢',
      playlists: '我的歌单',
      collected: '收藏歌单',
      albums: '收藏专辑',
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

  // 「收藏专辑」卡片只显示总数，单独取一页（size=1）拿 total 即可；
  // 与上面歌单的拉取分开，避免它失败时把其它卡片的数据一起清空。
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
    // 返回卡片墙时无条件清掉跳转意图与定位信息，避免残留污染下一次跳转
    clearJumpIntent()
    setJumpScrollInfo(null)
    setPage('home')
  }, [])

  const handleJumpPosition = useCallback(() => {
    const intent = peekJumpIntent()
    if (!intent || intent.source !== 'tx') return

    /**
     * @param keepIntent 目标子页是否会自己消费意图。
     *   只有 `PlaylistList` 会（它挂载时 peek 一次、数据到了再补跳）；
     *   其余子页都是靠 `initialScrollToInfo` 这个 prop 拿信息，所以必须在这里清掉意图，
     *   否则它会残留下来，等用户下次手动进入本页时被误当成一次新的跳转。
     */
    const go = (nextPage: Page, scrollInfo: LX.Music.MusicInfoOnline | null, keepIntent = false) => {
      if (pageRef.current === nextPage) {
        // 已经停在目标子页：子列表会靠 jumpListPosition 事件自己滚过去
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
      // 我的歌单 / 收藏歌单 里的卡片：PlaylistList 会同时查两个列表并打开命中的那张
      go('playlists', null, true)
      return
    }

    // 其余 kind（topCard / personalFm / cloud / userList / search / playHistory）不属于本页
    clearJumpIntent()
  }, [])

  useEffect(() => {
    // 挂载时先消费一次：OnlinePlaylist 在 nav 切换时会卸载重挂本组件，
    // 这正是「切到 QQ 平台页」的时机。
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

  // 手动点卡片进入子页：清掉跳转上下文，避免被上一次的定位信息干扰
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
      <PlatformSwitcher active="tx" subtitle="QQ音乐空间" />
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
          count={`${firstPlaylist?.songCount ?? 0} 首`}
          onPress={() => goPage('liked')}
        />
        <OnlinePlaylistCard
          icon="music-list"
          title="我的歌单"
          count={`${visiblePlaylists.length} 个`}
          onPress={() => goPage('playlists')}
        />
        <OnlinePlaylistCard
          icon="album-disc"
          title="收藏歌单"
          count={`${collectedCount} 个`}
          onPress={() => goPage('collected')}
        />
        <OnlinePlaylistCard
          icon="album-disc"
          title="收藏专辑"
          count={`${albumCount} 张`}
          onPress={() => goPage('albums')}
        />
        <OnlinePlaylistCard
          icon="music-list"
          title="主页推荐"
          subtitle="精选推荐内容"
          onPress={() => goPage('recommendHome')}
        />
        <OnlinePlaylistCard
          icon="music-list"
          title="雷达推荐"
          subtitle="根据口味推荐"
          onPress={() => goPage('radar')}
        />
        <OnlinePlaylistCard
          icon="album-disc"
          title="推荐歌单"
          subtitle="精选歌单内容"
          onPress={() => goPage('songlist')}
        />
        <OnlinePlaylistCard
          icon="music-list"
          title="推荐新歌"
          subtitle="发现最新音乐"
          onPress={() => goPage('newsong')}
        />
        <OnlinePlaylistCard
          icon="heartbeat"
          title="猜你喜欢"
          subtitle="根据你的口味推荐"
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
