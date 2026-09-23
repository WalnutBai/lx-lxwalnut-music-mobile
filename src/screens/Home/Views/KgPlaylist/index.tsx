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

/** 跳转意图里的 `section`（= listId 后缀）→ 本页的 Page */
const REC_SECTION_TO_PAGE: Partial<Record<string, Page>> = {
  recommend: 'daily',
  everyday: 'newSongs',
}

export default memo(() => {
  const playlists = useKgSubscribedPlaylists()
  const bottomSafePadding = useBottomPlayerSafePadding()
  const [page, setPage] = useState<Page>('home')
  // 长按播放器定位：需要滚到目标歌曲时把歌曲信息交给子列表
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
    // 返回卡片墙时无条件清掉跳转意图与定位信息，避免残留污染下一次跳转
    clearJumpIntent()
    setJumpScrollInfo(null)
    setPage('home')
  }, [])

  const handleJumpPosition = useCallback(() => {
    const intent = peekJumpIntent()
    if (!intent || intent.source !== 'kg') return

    /**
     * @param keepIntent 目标子页是否会自己消费意图。
     *   只有 `PlaylistList`（我的歌单/收藏歌单）和 `KgTopCard`（歌曲推荐）会；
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

    if (intent.kind === 'topCard') {
      // cardId 由 KgTopCard 自己从 playMusicInfo.listId 解析，它挂载时会 peek 一次意图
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
      // 我的歌单 / 收藏歌单 里的卡片：PlaylistList 会同时查两个列表并打开命中的那张
      go('playlists', null, true)
      return
    }

    // 其余 kind（personalFm / cloud / userList / search / playHistory）不属于本页
    clearJumpIntent()
  }, [])

  useEffect(() => {
    // 挂载时先消费一次：OnlinePlaylist 在 nav 切换时会卸载重挂本组件，
    // 这正是「切到酷狗平台页」的时机。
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

  // 手动点卡片进入子页：清掉跳转上下文，避免被上一次的定位信息干扰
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
        {/* 前四张卡片顺序（每日推荐/我喜欢/我的歌单/收藏歌单）为三平台统一规范，不要调整 */}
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
