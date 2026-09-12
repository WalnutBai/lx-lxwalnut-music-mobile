import { memo, useEffect, useRef, useState, useCallback } from 'react'
import { View, ScrollView, TouchableOpacity, StyleSheet } from 'react-native'
import OnlineList, { type OnlineListType } from '@/components/OnlineList'
import { toast } from '@/utils/tools'
import kgTopCard, { CARD_IDS, CARD_NAMES } from '@/utils/musicSdk/kg/topCard'
import { usePlayerMusicInfo } from '@/store/player/hook'
import { LIST_IDS } from '@/config/constant'
import { setTempList, setActiveList } from '@/core/list'
import { playList } from '@/core/player/player'
import { clearPlayedList } from '@/core/player/playedList'
import { setPlaylistTitle } from '@/core/common'
import { useTheme } from '@/store/theme/hook'
import Text from '@/components/common/Text'

const tabs = CARD_IDS.map((id) => ({ id, label: CARD_NAMES[id] ?? String(id) }))

const handlePlay = async (list: LX.Music.MusicInfoOnline[], listId: string, index = 0) => {
  await setTempList(listId, [...list])
  clearPlayedList()
  setActiveList(LIST_IDS.TEMP)
  void playList(LIST_IDS.TEMP, index)
}

export default memo(() => {
  const [cardId, setCardId] = useState<number>(CARD_IDS[0])
  const listRef = useRef<OnlineListType>(null)
  const theme = useTheme()
  const playerMusicInfo = usePlayerMusicInfo()

  useEffect(() => {
    setPlaylistTitle('歌曲推荐')
    return () => setPlaylistTitle(null)
  }, [])

  const fetchSongs = useCallback(async () => {
    try {
      listRef.current?.setStatus('refreshing')
      const songs: LX.Music.MusicInfoOnline[] = await kgTopCard.getCardSongs(cardId)

      if (songs && songs.length > 0) {
        listRef.current?.setList(songs, false)
        listRef.current?.setStatus('idle')
      } else {
        listRef.current?.setStatus('idle')
        toast(CARD_NAMES[cardId] ? `暂无${CARD_NAMES[cardId]}推荐` : '暂无推荐歌曲')
      }
    } catch (error) {
      console.error(`[KG TopCard] 获取 card=${cardId} 失败:`, error)
      toast('加载失败，请检查酷狗登录状态')
      listRef.current?.setStatus('error')
    }
  }, [cardId])

  useEffect(() => {
    fetchSongs()
  }, [fetchSongs])

  const handleRefresh = useCallback(() => {
    fetchSongs()
  }, [fetchSongs])

  const handlePlayList = useCallback((index: number) => {
    const list = listRef.current?.getList()
    if (!list) return
    const listId = `kg_topcard_${cardId}`
    handlePlay(list, listId, index)
  }, [cardId])

  const handleTabPress = (id: number) => {
    if (id === cardId) return
    setCardId(id)
  }

  return (
    <View style={{ flex: 1 }}>
      <View style={styles.tabs}>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.tabsRow}
        >
          {tabs.map((tab) => {
            const active = tab.id === cardId
            return (
              <TouchableOpacity
                key={tab.id}
                style={styles.tab}
                activeOpacity={0.7}
                onPress={() => handleTabPress(tab.id)}
              >
                <Text
                  size={14}
                  color={active ? theme['c-primary-font'] : theme['c-font']}
                  style={[
                    styles.tabText,
                    {
                      borderBottomColor: active ? theme['c-primary-font-active'] : 'transparent',
                    },
                  ]}
                >
                  {tab.label}
                </Text>
              </TouchableOpacity>
            )
          })}
        </ScrollView>
      </View>

      <View style={{ flex: 1 }}>
        <OnlineList
          ref={listRef}
          listId={`kg_topcard_${cardId}`}
          forcePlayList={true}
          playingId={playerMusicInfo.id}
          onPlayList={handlePlayList}
          onRefresh={handleRefresh}
          onLoadMore={() => {}}
          checkHomePagerIdle
        />
      </View>
    </View>
  )
})

const styles = StyleSheet.create({
  tabs: {
    flexDirection: 'row',
    borderBottomWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
  },
  tabsRow: {
    gap: 24,
    paddingHorizontal: 12,
  },
  tab: {
    alignItems: 'center',
  },
  tabText: {
    paddingTop: 10,
    paddingBottom: 8,
    borderBottomWidth: 2,
  },
})
