/**
 * QQ音乐歌单页面 - 显示用户自建歌单和收藏歌单
 */

import { memo, useEffect, useMemo, useState, useCallback, useRef } from 'react'
import {
  View,
  FlatList,
  RefreshControl,
  BackHandler,
  StyleSheet,
  Keyboard,
  TouchableOpacity,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from 'react-native'
import ListItem from './ListItem'
import txUserApi from '@/utils/musicSdk/tx/user'
import { useI18n } from '@/lang'
import { useTheme } from '@/store/theme/hook'
import Text from '@/components/common/Text'
import { toast, confirmDialog } from '@/utils/tools'
import SonglistDetail from '../../../SonglistDetail'
import commonState from '@/store/common/state'
import Menu, { type MenuType, type Position } from '@/components/common/Menu'
import ConfirmAlert, { type ConfirmAlertType } from '@/components/common/ConfirmAlert'
import Input from '@/components/common/Input'
import playerState from '@/store/player/state'
import { registerOnlinePlaylistBackHandler } from '@/utils/onlinePlaylistBackState'
import listState from '@/store/list/state'
import { LIST_IDS, TX_PLAYLIST_SCROLL_POSITION_KEY } from '@/config/constant'
import { useBottomPlayerSafePadding } from '@/hooks/useBottomPlayerSafePadding'
import { getListPosition, saveListPosition } from '@/utils/data'
import { peekJumpIntent, takeJumpIntent, getPlayingMusicInfo } from '@/core/jumpIntent'

interface PlaylistInfo {
  id: string
  name: string
  cover: string
  songCount: number
  desc: string
  isFavorites?: boolean
  isCollected?: boolean
  dirid?: number
  tid?: number | string
}

interface PlaylistListProps {
  mode?: 'created' | 'collected'
  hiddenPlaylistId?: string
}

type TabType = 'created' | 'collected'

export default memo(({ mode = 'created', hiddenPlaylistId }: PlaylistListProps) => {
  const t = useI18n()
  const theme = useTheme()
  const bottomSafePadding = useBottomPlayerSafePadding()
  const [activeTab, setActiveTab] = useState<TabType>(mode)
  const [createdPlaylists, setCreatedPlaylists] = useState<PlaylistInfo[]>([])
  const [collectedPlaylists, setCollectedPlaylists] = useState<PlaylistInfo[]>([])
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [selectedPlaylist, setSelectedPlaylist] = useState<any>(null)
  const selectedPlaylistRef = useRef(selectedPlaylist)
  selectedPlaylistRef.current = selectedPlaylist

  const [menuVisible, setMenuVisible] = useState(false)
  const menuRef = useRef<MenuType>(null)
  const selectedItemRef = useRef<PlaylistInfo | null>(null)

  const [createModalVisible, setCreateModalVisible] = useState(false)
  const createModalRef = useRef<ConfirmAlertType>(null)
  const [newPlaylistName, setNewPlaylistName] = useState('')

  const flatListRef = useRef<FlatList>(null)
  // 恢复完成前禁止保存：列表重挂载/数据刷新时初始 onScroll(0) 会覆盖已记忆位置
  const restoredRef = useRef(false)

  const playlists = useMemo(() => {
    const list = activeTab === 'created' ? createdPlaylists : collectedPlaylists
    if (!hiddenPlaylistId || activeTab !== 'created') return list
    return list.filter((item) => {
      const id = String(item.id).replace(/^tx__/, '')
      return id !== String(hiddenPlaylistId).replace(/^tx__/, '')
    })
  }, [activeTab, collectedPlaylists, createdPlaylists, hiddenPlaylistId])

  // 从歌单详情返回（selectedPlaylist 变 null）时重置恢复标记，重新恢复上次位置
  useEffect(() => {
    if (selectedPlaylist) return
    restoredRef.current = false
  }, [selectedPlaylist])

  // 列表展示（未打开详情）且数据就绪时恢复上次滚动位置；恢复完成前 onScroll 不保存
  useEffect(() => {
    if (selectedPlaylist || restoredRef.current || playlists.length === 0) return
    let cancelled = false
    void getListPosition(TX_PLAYLIST_SCROLL_POSITION_KEY).then((offset) => {
      if (cancelled) return
      flatListRef.current?.scrollToOffset({ offset, animated: false })
      restoredRef.current = true
    })
    return () => {
      cancelled = true
    }
  }, [selectedPlaylist, playlists])

  const handleScroll = ({ nativeEvent }: NativeSyntheticEvent<NativeScrollEvent>) => {
    if (!restoredRef.current) return
    void saveListPosition(TX_PLAYLIST_SCROLL_POSITION_KEY, nativeEvent.contentOffset.y)
  }

  const fetchCreatedPlaylists = useCallback(async (isRefresh = false) => {
    try {
      const lists = await txUserApi.getCreatedPlaylists()
      const visibleLists = lists.filter(
        (item: PlaylistInfo) =>
          !/^(猜你喜欢|猜您喜欢|每日\s*30\s*首|百万收藏|新歌推荐)/.test(
            String(item.name || '').trim()
          )
      )
      setCreatedPlaylists(visibleLists)
    } catch (err: any) {
      if (!isRefresh) toast(`获取自建歌单失败: ${err.message}`)
    }
  }, [])

  const fetchCollectedPlaylists = useCallback(async (isRefresh = false) => {
    try {
      const result = await txUserApi.getFavPlaylists(1, 50)
      setCollectedPlaylists(result.list || [])
    } catch (err: any) {
      if (!isRefresh) {
        toast(`获取收藏歌单失败: ${err.message}`)
      }
    }
  }, [])

  const fetchPlaylists = useCallback(
    async (isRefresh = false) => {
      try {
        if (isRefresh) {
          setRefreshing(true)
        } else {
          setLoading(true)
        }
        await Promise.all([fetchCreatedPlaylists(isRefresh), fetchCollectedPlaylists(isRefresh)])
      } catch (err: any) {
      } finally {
        setLoading(false)
        setRefreshing(false)
      }
    },
    [fetchCreatedPlaylists, fetchCollectedPlaylists]
  )

  useEffect(() => {
    fetchPlaylists()
  }, [fetchPlaylists])

  // 长按定位打开的歌单详情需要滚到正在播放的歌；手动点开时为 null
  const [detailScrollInfo, setDetailScrollInfo] = useState<LX.Music.MusicInfoOnline | null>(null)

  const openPlaylist = useCallback(
    (info: PlaylistInfo, scrollInfo: LX.Music.MusicInfoOnline | null) => {
      const playlistInfo = {
        id: info.id,
        name: info.name,
        author: '',
        img: info.cover,
        play_count: 0,
        desc: info.desc,
        source: 'tx',
        userId: '',
        total: info.songCount,
      }
      setDetailScrollInfo(scrollInfo)
      setSelectedPlaylist(playlistInfo)
    },
    []
  )

  const handleItemPress = useCallback(
    (info: PlaylistInfo) => openPlaylist(info, null),
    [openPlaylist]
  )

  // 收藏歌单的「取消收藏」：走 PlaylistFavWrite/CancelFavPlaylist，参数是歌单 tid（数字），
  // 不能用 deletePlaylist(dirid) —— 那是删自己的自建歌单，别人的歌单没有 dirid。
  const handleToggleFav = useCallback(async (item: PlaylistInfo) => {
    const tid = item.tid ?? item.id
    try {
      await txUserApi.favPlaylist(tid, false)
      toast('已取消收藏')
      setCollectedPlaylists((prev) =>
        prev.filter((p) => String(p.tid ?? p.id) !== String(tid))
      )
    } catch (err: any) {
      toast(`取消收藏失败: ${err.message}`)
    }
  }, [])

  const handleJumpPosition = useCallback((): boolean => {
    let listId = playerState.playMusicInfo.listId
    // 当 listId 为 temp 时，从临时列表元数据中获取真实 listId
    if (listId === LIST_IDS.TEMP) {
      listId = listState.tempListMeta.id
    }
    if (!listId || !listId.startsWith('tx__')) return false

    const txPlaylistId = listId.replace('tx__', '')
    const allPlaylists = [...createdPlaylists, ...collectedPlaylists]
    // 兼容两种 id 形态：有的接口给裸 id，有的给 `tx__<id>`
    const targetPlaylist = allPlaylists.find(
      (p) => String(p.id).replace(/^tx__/, '') === txPlaylistId
    )
    if (!targetPlaylist) return false

    requestAnimationFrame(() => {
      openPlaylist(targetPlaylist, getPlayingMusicInfo() as LX.Music.MusicInfoOnline | null)
    })
    return true
  }, [createdPlaylists, collectedPlaylists, openPlaylist])

  // 长按定位：本页是被「跳转意图」带进来的，但歌单数据是异步拉的，
  // 挂载那一刻可能还没有数据，所以数据到达后要补一次。
  const jumpPendingRef = useRef(false)

  useEffect(() => {
    const intent = peekJumpIntent()
    if (intent?.source === 'tx' && intent.kind === 'songlist' && intent.id) {
      takeJumpIntent()
      jumpPendingRef.current = true
    }

    global.app_event.on('jumpListPosition', handleJumpPosition)
    return () => {
      global.app_event.off('jumpListPosition', handleJumpPosition)
    }
  }, [handleJumpPosition])

  useEffect(() => {
    if (!jumpPendingRef.current) return
    if (createdPlaylists.length === 0 && collectedPlaylists.length === 0) return
    jumpPendingRef.current = false
    if (!handleJumpPosition()) toast('该歌单不在你的歌单列表中')
  }, [createdPlaylists, collectedPlaylists, handleJumpPosition])

  const onRefresh = useCallback(() => {
    fetchPlaylists(true)
  }, [fetchPlaylists])

  useEffect(
    () =>
      registerOnlinePlaylistBackHandler('tx-playlist-detail', 100, () => {
        if (!selectedPlaylistRef.current) return false
        setSelectedPlaylist(null)
        return true
      }),
    []
  )

  const handleBack = useCallback(() => {
    setSelectedPlaylist(null)
  }, [])

  const handleMenuPress = useCallback((item: PlaylistInfo, position: Position) => {
    selectedItemRef.current = item
    setMenuVisible(true)
    requestAnimationFrame(() => {
      menuRef.current?.show(position)
    })
  }, [])

  const handleMenuAction = useCallback(
    ({ action }: { action: string }) => {
      setMenuVisible(false)
      const item = selectedItemRef.current
      if (!item) return

      switch (action) {
        case 'create':
          setNewPlaylistName('')
          setCreateModalVisible(true)
          requestAnimationFrame(() => {
            createModalRef.current?.setVisible(true)
          })
          break
        case 'delete':
          confirmDialog({
            message: `确定要删除歌单"${item.name}"吗？`,
            confirmButtonText: '删除',
          }).then(async (confirmed) => {
            if (!confirmed) return
            if (!item.dirid) {
              toast('无法获取歌单信息')
              return
            }
            try {
              await txUserApi.deletePlaylist(item.dirid)
              toast('删除成功')
              await fetchPlaylists(true)
            } catch (err: any) {
              toast(`删除失败: ${err.message}`)
            }
          })
          break
      }
    },
    [fetchPlaylists]
  )

  const handleCreatePlaylist = useCallback(async () => {
    const name = newPlaylistName.trim()
    if (!name) {
      toast('歌单名不能为空')
      return
    }

    try {
      await txUserApi.createPlaylist(name)
      toast('创建成功')
      setNewPlaylistName('')
      createModalRef.current?.setVisible(false)
      await fetchPlaylists(true)
    } catch (err: any) {
      toast(`创建失败: ${err.message}`)
    }
  }, [newPlaylistName, fetchPlaylists])

  const renderTab = useCallback(
    (tab: TabType, label: string) => {
      const isActive = activeTab === tab
      return (
        <TouchableOpacity key={tab} style={styles.tabItem} onPress={() => setActiveTab(tab)}>
          <Text
            style={[
              styles.tabText,
              { borderBottomColor: isActive ? theme['c-primary-font-active'] : 'transparent' },
            ]}
            color={isActive ? theme['c-primary-font'] : theme['c-font']}
          >
            {label}
          </Text>
        </TouchableOpacity>
      )
    },
    [activeTab, theme]
  )

  return (
    <View style={{ flex: 1 }}>
      <View
        style={[{ flex: 1, overflow: 'hidden' }, selectedPlaylist ? { opacity: 0 } : null]}
        pointerEvents={selectedPlaylist ? 'none' : 'auto'}
      >
        {mode ? null : (
          <View style={[styles.tabBar, { borderBottomColor: theme['c-border-background'] }]}>
            {renderTab(
              'created',
              `自建歌单 (${createdPlaylists.filter((item) => !hiddenPlaylistId || String(item.id).replace(/^tx__/, '') !== String(hiddenPlaylistId).replace(/^tx__/, '')).length})`
            )}
            {renderTab('collected', `收藏歌单 (${collectedPlaylists.length})`)}
          </View>
        )}

        <FlatList
          ref={flatListRef}
          onScroll={handleScroll}
          scrollEventThrottle={100}
          onScrollBeginDrag={Keyboard.dismiss}
          data={playlists}
          renderItem={({ item }) => (
            <ListItem
              item={item}
              onPress={handleItemPress}
              onMenuPress={handleMenuPress}
              onToggleFav={handleToggleFav}
            />
          )}
          keyExtractor={(item) => `${item.id}-${item.isCollected ? 'collected' : 'created'}`}
          showsVerticalScrollIndicator={false}
          contentContainerStyle={{ paddingRight: 0, paddingBottom: bottomSafePadding }}
          refreshControl={
            <RefreshControl
              colors={[theme['c-primary']]}
              refreshing={refreshing}
              onRefresh={onRefresh}
            />
          }
          ListEmptyComponent={
            loading ? null : (
              <View style={styles.emptyContainer}>
                <Text style={styles.emptyText}>
                  {playlists.length === 0 ? t('list_empty') : ''}
                </Text>
              </View>
            )
          }
        />
      </View>
      {selectedPlaylist && (
        <View style={[StyleSheet.absoluteFill]}>
          <SonglistDetail
            info={selectedPlaylist}
            onBack={handleBack}
            initialScrollToInfo={detailScrollInfo}
          />
        </View>
      )}
      {menuVisible && (
        <Menu
          ref={menuRef}
          menus={[
            { action: 'create', label: '新建歌单' },
            { action: 'delete', label: '删除歌单' },
          ]}
          onPress={handleMenuAction}
          onHide={() => setMenuVisible(false)}
          presentation="sheet"
          actionSheetInfo={{
            title: selectedItemRef.current?.name ?? '歌单',
            subtitle: 'QQ 音乐歌单',
            image: selectedItemRef.current?.cover,
          }}
        />
      )}
      {createModalVisible && (
        <ConfirmAlert
          ref={createModalRef}
          onConfirm={handleCreatePlaylist}
          onHide={() => setCreateModalVisible(false)}
          title="新建歌单"
        >
          <Input
            value={newPlaylistName}
            onChangeText={setNewPlaylistName}
            placeholder="请输入歌单名称"
            style={{ backgroundColor: theme['c-primary-input-background'] }}
          />
        </ConfirmAlert>
      )}
    </View>
  )
})

const styles = StyleSheet.create({
  tabBar: {
    flexDirection: 'row',
    borderBottomWidth: 1,
  },
  tabItem: {
    flex: 1,
    paddingVertical: 3,
    alignItems: 'center',
  },
  tabText: {
    paddingBottom: 3,
    borderBottomWidth: 2,
  },
  emptyContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingTop: 100,
  },
  emptyText: {
    fontSize: 14,
    opacity: 0.7,
  },
})
