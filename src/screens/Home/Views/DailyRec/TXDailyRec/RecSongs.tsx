import { memo, useCallback, useEffect, useRef, useState } from 'react'
import { View } from 'react-native'
import OnlineList, { type OnlineListType } from '@/components/OnlineList'
import { toast } from '@/utils/tools'
import txApi from '@/utils/musicSdk/tx'
import { toNewMusicInfo } from '@/utils'
import * as playlistService from '@/core/xiaomusic/xiaomiPlaylistService'
import { usePlayerMusicInfo } from '@/store/player/hook'
import { LIST_IDS } from '@/config/constant'
import { setTempList, setActiveList } from '@/core/list'
import { playList } from '@/core/player/player'
import { clearPlayedList } from '@/core/player/playedList'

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
    .map((song) => (song.meta?.picUrl ? song : toNewMusicInfo(song)))
    .filter((song): song is LX.Music.MusicInfoOnline => Boolean(song) && song.source !== 'local')

export default memo(({ type }: Props) => {
  const listRef = useRef<OnlineListType>(null)
  const playerMusicInfo = usePlayerMusicInfo()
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
        case 'home': {
          // 主页推荐：App 首页推荐流的个性化歌曲（musickey 下该流没有歌单卡）
          const response = await txApi.dailyRec.getHomeRecommendSongs()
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
    listRef.current?.setStatus('refreshing')
    void fetchSongs()
  }, [type, fetchSongs])

  const handleRefresh = useCallback(() => {
    listRef.current?.setStatus('refreshing')
    void fetchSongs()
  }, [fetchSongs])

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
