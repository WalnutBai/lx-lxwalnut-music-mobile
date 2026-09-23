/**
 * Kugou Music playlist page - Displays user-created and collected playlists (replicating QQ Music playlist page)
 */

import { memo, useEffect, useState, useCallback, useRef } from 'react'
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
import {
  getUserPlaylists,
  subscribePlaylist,
  unsubscribePlaylist,
} from '@/utils/musicSdk/kg/utils/api'
import { useI18n } from '@/lang'
import { useTheme } from '@/store/theme/hook'
import { useSettingValue } from '@/store/setting/hook'
import Text from '@/components/common/Text'
import { toast, confirmDialog } from '@/utils/tools'
import SonglistDetail from '../../../SonglistDetail'
import { registerOnlinePlaylistBackHandler } from '@/utils/onlinePlaylistBackState'
import commonState from '@/store/common/state'
import Menu, { type MenuType, type Position } from '@/components/common/Menu'
import ConfirmAlert, { type ConfirmAlertType } from '@/components/common/ConfirmAlert'
import Input from '@/components/common/Input'
import playerState from '@/store/player/state'
import listState from '@/store/list/state'
import { LIST_IDS, KG_PLAYLIST_SCROLL_POSITION_KEY } from '@/config/constant'
import { useBottomPlayerSafePadding } from '@/hooks/useBottomPlayerSafePadding'
import { getListPosition, saveListPosition } from '@/utils/data'
import { peekJumpIntent, takeJumpIntent, getPlayingMusicInfo } from '@/core/jumpIntent'

interface PlaylistInfo {
  id: string
  listid?: number
  name: string
  cover: string
  songCount: number
  desc: string
  isFavorites?: boolean
  isCollected?: boolean
}

type TabType = 'created' | 'collected'

export default memo(({ mode = 'created' }: { mode?: TabType }) => {
  const t = useI18n()
  const theme = useTheme()
  const kgCookie = useSettingValue('common.kg_cookie') as string
  const bottomSafePadding = useBottomPlayerSafePadding()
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

  const playlists =
    mode === 'created' ? createdPlaylists.filter((item) => !item.isFavorites) : collectedPlaylists

  // 从歌单详情返回（selectedPlaylist 变 null）时重置恢复标记，重新恢复上次位置
  useEffect(() => {
    if (selectedPlaylist) return
    restoredRef.current = false
  }, [selectedPlaylist])

  // 列表展示（未打开详情）且数据就绪时恢复上次滚动位置；恢复完成前 onScroll 不保存
  useEffect(() => {
    if (selectedPlaylist || restoredRef.current || playlists.length === 0) return
    let cancelled = false
    void getListPosition(KG_PLAYLIST_SCROLL_POSITION_KEY).then((offset) => {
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
    void saveListPosition(KG_PLAYLIST_SCROLL_POSITION_KEY, nativeEvent.contentOffset.y)
  }

  const fetchPlaylists = useCallback(
    async (isRefresh = false) => {
      if (!kgCookie) {
        setCreatedPlaylists([])
        setCollectedPlaylists([])
        setLoading(false)
        return
      }
      try {
        if (isRefresh) {
          setRefreshing(true)
        } else {
          setLoading(true)
        }
        const result = await getUserPlaylists(kgCookie)
        if (result.success && result.data) {
          setCreatedPlaylists(result.data.createdList || [])
          setCollectedPlaylists(result.data.collectedList || [])
        } else if (!isRefresh) {
          toast(`获取歌单失败: ${result.message}`)
        }
      } catch (err: any) {
        console.error('获取酷狗歌单失败:', err instanceof Error ? err.message : err)
        if (!isRefresh) {
          toast(`获取歌单失败: ${err.message}`)
        }
      } finally {
        setLoading(false)
        setRefreshing(false)
      }
    },
    [kgCookie]
  )

  useEffect(() => {
    fetchPlaylists()
  }, [fetchPlaylists])

  const onRefresh = useCallback(() => {
    fetchPlaylists(true)
  }, [fetchPlaylists])

  useEffect(
    () =>
      registerOnlinePlaylistBackHandler('kg-playlist-detail', 100, () => {
        if (!selectedPlaylistRef.current) return false
        setSelectedPlaylist(null)
        return true
      }),
    []
  )

  // 长按定位打开的歌单详情需要滚到正在播放的歌；手动点开时为 null
  const [detailScrollInfo, setDetailScrollInfo] = useState<LX.Music.MusicInfoOnline | null>(null)

  const openPlaylist = useCallback(
    (info: PlaylistInfo, scrollInfo: LX.Music.MusicInfoOnline | null) => {
      const playlistInfo = {
        id: info.id,
        listid: info.listid,
        name: info.name,
        author: '',
        img: info.cover,
        play_count: 0,
        desc: info.desc,
        source: 'kg',
        userId: '',
        total: info.songCount,
        isFavorites: info.isFavorites,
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

  const handleJumpPosition = useCallback((): boolean => {
    let listId = playerState.playMusicInfo.listId
    if (listId === LIST_IDS.TEMP) {
      listId = listState.tempListMeta.id
    }
    if (!listId || !listId.startsWith('kg__')) return false

    const kgPlaylistId = listId.replace('kg__', '')
    const allPlaylists = [...createdPlaylists, ...collectedPlaylists]
    // 酷狗的 id 有两种形态（`id` 与 `listid`），两个都比一遍
    const targetPlaylist = allPlaylists.find(
      (p) => String(p.id) === kgPlaylistId || String(p.listid) === kgPlaylistId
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
    if (intent?.source === 'kg' && intent.kind === 'songlist' && intent.id) {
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
            if (!item.listid) {
              toast('无法获取歌单信息')
              return
            }
            try {
              const result = await unsubscribePlaylist(kgCookie, item.listid)
              if (result.success) {
                toast('删除成功')
                await fetchPlaylists(true)
              } else {
                toast(`删除失败: ${result.message}`)
              }
            } catch (err: any) {
              toast(`删除失败: ${err.message}`)
            }
          })
          break
      }
    },
    [fetchPlaylists, kgCookie]
  )

  const handleCreatePlaylist = useCallback(async () => {
    const name = newPlaylistName.trim()
    if (!name) {
      toast('歌单名不能为空')
      return
    }

    try {
      const result = await subscribePlaylist(kgCookie, {
        name,
        list_create_userid: 0,
        list_create_listid: 0,
        type: 0,
      })
      if (result.success) {
        toast('创建成功')
        setNewPlaylistName('')
        createModalRef.current?.setVisible(false)
        await fetchPlaylists(true)
      } else {
        toast(`创建失败: ${result.message}`)
      }
    } catch (err: any) {
      toast(`创建失败: ${err.message}`)
    }
  }, [newPlaylistName, fetchPlaylists, kgCookie])

  return (
    <View style={{ flex: 1 }}>
      <View
        style={[{ flex: 1, overflow: 'hidden' }, selectedPlaylist ? { opacity: 0 } : null]}
        pointerEvents={selectedPlaylist ? 'none' : 'auto'}
      >
        <FlatList
          ref={flatListRef}
          onScroll={handleScroll}
          scrollEventThrottle={100}
          onScrollBeginDrag={Keyboard.dismiss}
          data={playlists}
          renderItem={({ item }) => (
            <ListItem item={item} onPress={handleItemPress} onMenuPress={handleMenuPress} />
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
            subtitle: '酷狗音乐歌单',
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
