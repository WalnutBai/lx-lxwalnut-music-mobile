import { memo, useCallback, useEffect, useRef, useState } from 'react'
import { View, FlatList, TouchableOpacity, Image, RefreshControl } from 'react-native'
import OnlineList, { type OnlineListType } from '@/components/OnlineList'
import Text from '@/components/common/Text'
import { useTheme } from '@/store/theme/hook'
import { createStyle, toast } from '@/utils/tools'
import txApi from '@/utils/musicSdk/tx'
import { toNewMusicInfo } from '@/utils'
import * as playlistService from '@/core/xiaomusic/xiaomiPlaylistService'
import { usePlayerMusicInfo } from '@/store/player/hook'
import { LIST_IDS } from '@/config/constant'
import { setTempList, setActiveList } from '@/core/list'
import { playList } from '@/core/player/player'
import { clearPlayedList } from '@/core/player/playedList'
import { type ListInfoItem } from '@/store/songlist/state'

type RecType = 'daily' | 'guess' | 'home' | 'radar' | 'newsong'

interface Props {
  type: RecType
  onOpenDetail?: (playlistInfo: ListInfoItem) => void
}

const handlePlay = async (list: LX.Music.MusicInfoOnline[], listId: string, index = 0) => {
  await setTempList(listId, [...list])
  clearPlayedList()
  setActiveList(LIST_IDS.TEMP)
  void playList(LIST_IDS.TEMP, index)
}
const normalizeSongs = (songs: LX.Music.MusicInfoOnline[]): LX.Music.MusicInfoOnline[] =>
  songs
    .map((song) => song.meta?.picUrl ? song : toNewMusicInfo(song))
    .filter((song): song is LX.Music.MusicInfoOnline => Boolean(song) && song.source !== 'local')

const PlaylistItem = ({
  item,
  onPress,
}: {
  item: { id: string; name: string; cover: string; playCount: number }
  onPress: () => void
}) => {
  const theme = useTheme()
  return (
    <TouchableOpacity style={styles.item} onPress={onPress} activeOpacity={0.7}>
      <Image
        source={{ uri: item.cover || 'https://y.gtimg.cn/mediastyle/y/img/cover_qzone_130.jpg' }}
        style={styles.cover}
      />
      <View style={styles.info}>
        <Text style={styles.title} color={theme['c-font']} numberOfLines={1}>
          {item.name}
        </Text>
        <Text style={styles.subtitle} color={theme['c-font-label']} size={12}>
          {item.playCount > 0 ? `${(item.playCount / 10000).toFixed(1)}万` : '推荐'}
        </Text>
      </View>
    </TouchableOpacity>
  )
}

export default memo(({ type, onOpenDetail }: Props) => {
  const listRef = useRef<OnlineListType>(null)
  const playerMusicInfo = usePlayerMusicInfo()
  const [playlists, setPlaylists] = useState<
    { id: string; name: string; cover: string; playCount: number }[]
  >([])
  const [loading, setLoading] = useState(false)
  const theme = useTheme()

  const loadPlaylists = useCallback(
    async (refresh = false) => {
      if (type !== 'home') return
      if (!refresh && playlists.length > 0) return
      setLoading(true)
      try {
        const result = await txApi.dailyRec.getHomeFeed()
        const list = (result?.list ?? []).filter((item: any) => {
          const name = String(item.name || '').trim()
          return !/^(猜你喜欢|猜您喜欢|每日\s*30\s*首|百万收藏|新歌推荐)/.test(name)
        })
        setPlaylists(
          list.map((item: any) => ({
            id: String(item.id),
            name: item.name,
            cover: item.cover,
            playCount: item.playCount,
          }))
        )
      } catch {
        toast('加载失败', 'long')
      } finally {
        setLoading(false)
      }
    },
    [type, playlists.length]
  )

  const fetchSongs = useCallback(async () => {
    try {
      let result: { list: LX.Music.MusicInfoOnline[] } | null = null
      switch (type) {
        case 'daily': {
          const response = await txApi.dailyRec.getDailyRecommend()
          result = { list: (response?.list ?? []).slice(0, 30) }
          break
        }
        case 'guess': {
          const response = await txApi.dailyRec.getGuessRecommend()
          result = { list: response?.list ?? [] }
          break
        }
        case 'radar': {
          const response = await txApi.dailyRec.getRadarRecommend()
          result = { list: response?.list ?? [] }
          break
        }
        case 'newsong': {
          const response = await txApi.dailyRec.getRecommendNewsong()
          result = { list: response?.list ?? [] }
          break
        }
        default:
          return
      }
      const normalizedList = normalizeSongs(result.list)
      listRef.current?.setList(normalizedList, false)
      listRef.current?.setStatus('idle')
    } catch {
      toast('加载失败', 'long')
      listRef.current?.setStatus('error')
    }
  }, [type])

  useEffect(() => {
    if (type === 'home') void loadPlaylists()
    else {
      listRef.current?.setStatus('refreshing')
      void fetchSongs()
    }
  }, [type, loadPlaylists, fetchSongs])

  const handleRefresh = useCallback(() => {
    if (type === 'home') void loadPlaylists(true)
    else {
      listRef.current?.setStatus('refreshing')
      void fetchSongs()
    }
  }, [type, loadPlaylists, fetchSongs])

  const handlePlayList = useCallback(
    (index: number) => {
      const list = listRef.current?.getList()
      if (list) void handlePlay(list, `tx_daily_rec_${type}`, index)
    },
    [type]
  )

  const handlePushToXiaomi = useCallback(
    (selectInfo: { musicInfo: LX.Music.MusicInfoOnline; index: number }) => {
      const list = listRef.current?.getList()
      if (!list?.length) {
        toast('歌单为空')
        return
      }
      playlistService.pushPlaylist(list, '', selectInfo.index)
      toast(`已推送 ${list.length} 首到小爱音箱`)
    },
    []
  )

  const handlePlaylistPress = useCallback(
    (item: { id: string; name: string; cover: string; playCount: number }) => {
      onOpenDetail?.({
        id: item.id,
        name: item.name,
        img: item.cover,
        songCount: 0,
        playCount: item.playCount,
        source: 'tx',
        author: '',
      })
    },
    [onOpenDetail]
  )

  if (type === 'home') {
    return (
      <FlatList
        data={playlists}
        renderItem={({ item }) => (
          <PlaylistItem item={item} onPress={() => handlePlaylistPress(item)} />
        )}
        keyExtractor={(item) => item.id}
        refreshControl={
          <RefreshControl
            colors={[theme['c-primary']]}
            refreshing={loading}
            onRefresh={handleRefresh}
          />
        }
      />
    )
  }

  return (
    <View style={{ flex: 1 }}>
      <OnlineList
        ref={listRef}
        listId={`tx_daily_rec_${type}`}
        forcePlayList={true}
        playingId={playerMusicInfo.id}
        onPlayList={handlePlayList}
        onRefresh={handleRefresh}
        onLoadMore={() => {}}
        checkHomePagerIdle
        onPushToXiaomi={handlePushToXiaomi}
      />
    </View>
  )
})

const styles = createStyle({
  item: {
    flexDirection: 'row',
    padding: 15,
    borderBottomWidth: 0.5,
    borderBottomColor: 'rgba(0,0,0,0.05)',
    alignItems: 'center',
  },
  cover: { width: 60, height: 60, borderRadius: 6 },
  info: { flex: 1, marginLeft: 12, justifyContent: 'center' },
  title: { fontSize: 15, fontWeight: '500' },
  subtitle: { marginTop: 4 },
})
