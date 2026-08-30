import { memo, useEffect, useRef, useCallback } from 'react'
import { View } from 'react-native'
import OnlineList, { type OnlineListType } from '@/components/OnlineList'
import { createStyle, toast } from '@/utils/tools'
import kgDailyRec from '@/utils/musicSdk/kg/dailyRec'
import * as playlistService from '@/core/xiaomusic/xiaomiPlaylistService'
import { usePlayerMusicInfo } from '@/store/player/hook'
import { LIST_IDS } from '@/config/constant'
import { setTempList, setActiveList } from '@/core/list'
import { playList } from '@/core/player/player'
import { clearPlayedList } from '@/core/player/playedList'

type RecType = 'recommend' | 'everyday'

interface Props {
  type: RecType
}

const handlePlay = async (list: LX.Music.MusicInfoOnline[], listId: string, index = 0) => {
  await setTempList(listId, [...list])
  clearPlayedList()
  setActiveList(LIST_IDS.TEMP)
  void playList(LIST_IDS.TEMP, index)
}

export default memo(({ type }: Props) => {
  const listRef = useRef<OnlineListType>(null)
  const playerMusicInfo = usePlayerMusicInfo()

  const fetchSongs = useCallback(async () => {
    try {
      listRef.current?.setStatus('refreshing')
      let songs: LX.Music.MusicInfoOnline[] = []

      switch (type) {
        case 'recommend':
          songs = await kgDailyRec.getRecommendSongs()
          break
        case 'everyday':
          songs = await kgDailyRec.getNewSongs()
          break
      }

      if (songs && songs.length > 0) {
        const visibleSongs = type === 'recommend' ? songs.slice(0, 30) : songs
        listRef.current?.setList(visibleSongs, false)
        listRef.current?.setStatus('idle')
      } else {
        listRef.current?.setStatus('idle')
        toast('暂无推荐歌曲')
      }
    } catch (error) {
      console.error(`[KG DailyRec] 获取${type}失败:`, error)
      toast('加载失败，请检查酷狗登录状态')
      listRef.current?.setStatus('error')
    }
  }, [type])

  useEffect(() => {
    fetchSongs()
  }, [fetchSongs])

  const handleRefresh = useCallback(() => {
    fetchSongs()
  }, [fetchSongs])

  const handlePlayList = useCallback((index: number) => {
    const list = listRef.current?.getList()
    if (!list) return
    const listId = `kg_daily_rec_${type}`
    handlePlay(list, listId, index)
  }, [type])

  const handlePushToXiaomi = useCallback((selectInfo: { musicInfo: LX.Music.MusicInfoOnline; index: number }) => {
    const list = listRef.current?.getList()
    if (!list || !list.length) {
      toast('歌单为空')
      return
    }
    console.log(`[推送小爱] (酷狗每日推荐) 歌曲数: ${list.length}, 点击索引: ${selectInfo.index}`)
    playlistService.pushPlaylist(list, '', selectInfo.index)
    toast(`已推送每日推荐 ${list.length} 首到小爱音箱`)
  }, [])

  return (
    <View style={{ flex: 1 }}>
      <OnlineList
        ref={listRef}
        listId={`kg_daily_rec_${type}`}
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
