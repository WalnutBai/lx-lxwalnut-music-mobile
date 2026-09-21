import { memo, useEffect, useRef, useState, useCallback } from 'react'
import { View, ScrollView, TouchableOpacity, StyleSheet } from 'react-native'
import OnlineList, { type OnlineListType } from '@/components/OnlineList'
import { toast } from '@/utils/tools'
import kgTopCard, { CARD_IDS, CARD_NAMES } from '@/utils/musicSdk/kg/topCard'
import { usePlayerMusicInfo } from '@/store/player/hook'
import playerState from '@/store/player/state'
import { LIST_IDS } from '@/config/constant'
import { setTempList, setActiveList } from '@/core/list'
import { playList } from '@/core/player/player'
import { clearPlayedList } from '@/core/player/playedList'
import { setPlaylistTitle } from '@/core/common'
import { useTheme } from '@/store/theme/hook'
import Text from '@/components/common/Text'
import { peekJumpIntent, takeJumpIntent, getPlayingMusicInfo } from '@/core/jumpIntent'

const tabs = CARD_IDS.map((id) => ({ id, label: CARD_NAMES[id] ?? String(id) }))

const handlePlay = async (list: LX.Music.MusicInfoOnline[], listId: string, index = 0) => {
  await setTempList(listId, [...list])
  clearPlayedList()
  setActiveList(LIST_IDS.TEMP)
  void playList(LIST_IDS.TEMP, index)
}

/** 从跳转意图里解析「歌曲推荐」的目标卡片 id，解析不出来返回 null */
const resolveIntentCardId = (): number | null => {
  const intent = peekJumpIntent()
  if (intent?.source !== 'kg' || intent.kind !== 'topCard' || !intent.id) return null
  const targetId = Number(intent.id)
  return Number.isFinite(targetId) && CARD_IDS.includes(targetId) ? targetId : null
}

export default memo(() => {
  // 长按定位：列表加载完成后滚到目标歌曲。
  // 必须声明在 useState 之前 —— 下面的惰性初始化会写这个 ref。
  const pendingScrollRef = useRef(false)
  const [cardId, setCardId] = useState<number>(() => {
    // 挂载时若带着「歌曲推荐」跳转意图，直接以目标卡片为初始 tab。
    // 不能「先按默认 tab 渲染、再在 effect 里 setCardId 切过去」：
    // 那样会先发一次默认卡片的请求，而它返回时会消费掉 pendingScrollRef，
    // 等目标卡片的请求回来时标记已被清掉，就再也不会滚到目标歌曲了。
    const targetId = resolveIntentCardId()
    if (targetId != null) {
      pendingScrollRef.current = true
      return targetId
    }
    return CARD_IDS[0]
  })
  const listRef = useRef<OnlineListType>(null)
  const theme = useTheme()
  const playerMusicInfo = usePlayerMusicInfo()

  const cardIdRef = useRef(cardId)
  cardIdRef.current = cardId

  useEffect(() => {
    setPlaylistTitle('歌曲推荐')
    return () => setPlaylistTitle(null)
  }, [])

  const scrollToPlaying = useCallback(() => {
    const info = getPlayingMusicInfo() as LX.Music.MusicInfoOnline | null
    if (info) listRef.current?.scrollToInfo(info)
  }, [])

  const handleJumpPosition = useCallback(() => {
    const listId = playerState.playMusicInfo.listId
    if (!listId || !listId.startsWith('kg_topcard_')) return
    const targetCardId = Number(listId.replace('kg_topcard_', ''))
    // 只认可展示的卡片，避免切到「未知卡片 5」这种没有 tab 的 id
    if (!Number.isFinite(targetCardId) || !CARD_IDS.includes(targetCardId)) return
    if (targetCardId !== cardIdRef.current) {
      // 目标卡片不是当前这张：切过去，等数据到了再滚
      pendingScrollRef.current = true
      setCardId(targetCardId)
      return
    }
    scrollToPlaying()
  }, [scrollToPlaying])

  useEffect(() => {
    // 挂载时消费跳转意图：确认这次挂载是「长按定位」驱动的。
    // cardId 已经在 useState 的惰性初始化里对齐过了，这里只负责把意图清掉 + 兜底。
    const intent = takeJumpIntent()
    if (intent?.source === 'kg' && intent.kind === 'topCard' && intent.id) {
      const targetId = Number(intent.id)
      if (Number.isFinite(targetId) && CARD_IDS.includes(targetId)) {
        if (targetId !== cardIdRef.current) setCardId(targetId)
        pendingScrollRef.current = true
      }
    }

    global.app_event.on('jumpListPosition', handleJumpPosition)
    return () => {
      global.app_event.off('jumpListPosition', handleJumpPosition)
    }
  }, [handleJumpPosition])

  const fetchSongs = useCallback(async () => {
    try {
      listRef.current?.setStatus('refreshing')
      const songs: LX.Music.MusicInfoOnline[] = await kgTopCard.getCardSongs(cardId)

      if (songs && songs.length > 0) {
        listRef.current?.setList(songs, false)
        listRef.current?.setStatus('idle')
        if (pendingScrollRef.current) {
          pendingScrollRef.current = false
          setTimeout(scrollToPlaying, 200)
        }
      } else {
        listRef.current?.setStatus('idle')
        toast(CARD_NAMES[cardId] ? `暂无${CARD_NAMES[cardId]}推荐` : '暂无推荐歌曲')
      }
    } catch (error) {
      console.error(`[KG TopCard] 获取 card=${cardId} 失败:`, error instanceof Error ? error.message : error)
      toast('加载失败，请检查酷狗登录状态')
      listRef.current?.setStatus('error')
    }
  }, [cardId, scrollToPlaying])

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
