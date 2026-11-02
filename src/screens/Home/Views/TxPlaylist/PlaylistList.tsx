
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
  const restoredRef = useRef(false)

  const playlists = useMemo(() => {
    const list = activeTab === 'created' ? createdPlaylists : collectedPlaylists
    if (!hiddenPlaylistId || activeTab !== 'created') return list
    return list.filter((item) => {
      const id = String(item.id).replace(/^tx__/, '')
      return id !== String(hiddenPlaylistId).replace(/^tx__/, '')
    })
  }, [activeTab, collectedPlaylists, createdPlaylists, hiddenPlaylistId])

  useEffect(() => {
    if (selectedPlaylist) return
    restoredRef.current = false
  }, [selectedPlaylist])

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
      if (!isRefresh) toast(t('tx_created_playlist_failed', { message: err.message }))
    }
  }, [])

  const fetchCollectedPlaylists = useCallback(async (isRefresh = false) => {
    try {
      const result = await txUserApi.getFavPlaylists(1, 50)
      setCollectedPlaylists(result.list || [])
    } catch (err: any) {
      if (!isRefresh) {
        toast(t('tx_collected_playlist_failed', { message: err.message }))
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

  const handleToggleFav = useCallback(async (item: PlaylistInfo) => {
    const tid = item.tid ?? item.id
    try {
      await txUserApi.favPlaylist(tid, false)
      toast(t('music_uncollect_success'))
      setCollectedPlaylists((prev) =>
        prev.filter((p) => String(p.tid ?? p.id) !== String(tid))
      )
    } catch (err: any) {
      toast(t('music_uncollect_failed', { message: err.message }))
    }
  }, [])

  const handleJumpPosition = useCallback((): boolean => {
    let listId = playerState.playMusicInfo.listId
    if (listId === LIST_IDS.TEMP) {
      listId = listState.tempListMeta.id
    }
    if (!listId || !listId.startsWith('tx__')) return false

    const txPlaylistId = listId.replace('tx__', '')
    const allPlaylists = [...createdPlaylists, ...collectedPlaylists]
    const targetPlaylist = allPlaylists.find(
      (p) => String(p.id).replace(/^tx__/, '') === txPlaylistId
    )
    if (!targetPlaylist) return false

    requestAnimationFrame(() => {
      openPlaylist(targetPlaylist, getPlayingMusicInfo() as LX.Music.MusicInfoOnline | null)
    })
    return true
  }, [createdPlaylists, collectedPlaylists, openPlaylist])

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
    if (!handleJumpPosition()) toast(t('tx_playlist_not_in_list'))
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
            message: t('tx_delete_playlist_confirm', { name: item.name }),
            confirmButtonText: t('common_delete'),
          }).then(async (confirmed) => {
            if (!confirmed) return
            if (!item.dirid) {
              toast(t('playlist_info_unavailable'))
              return
            }
            try {
              await txUserApi.deletePlaylist(item.dirid)
              toast(t('delete_success'))
              await fetchPlaylists(true)
            } catch (err: any) {
              toast(t('delete_failed_detail', { message: err.message }))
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
      toast(t('playlist_name_required'))
      return
    }

    try {
      await txUserApi.createPlaylist(name)
      toast(t('playlist_create_success'))
      setNewPlaylistName('')
      createModalRef.current?.setVisible(false)
      await fetchPlaylists(true)
    } catch (err: any) {
      toast(t('playlist_create_failed', { message: err.message }))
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
              t('tx_created_playlists_tab', {
                num: createdPlaylists.filter(
                  (item) =>
                    !hiddenPlaylistId ||
                    String(item.id).replace(/^tx__/, '') !==
                      String(hiddenPlaylistId).replace(/^tx__/, '')
                ).length,
              })
            )}
            {renderTab('collected', t('tx_collected_playlists_tab', { num: collectedPlaylists.length }))}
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
            { action: 'create', label: t('playlist_create_action') },
            { action: 'delete', label: t('playlist_delete_action') },
          ]}
          onPress={handleMenuAction}
          onHide={() => setMenuVisible(false)}
          presentation="sheet"
          actionSheetInfo={{
            title: selectedItemRef.current?.name ?? t('playlist_default_name'),
            subtitle: t('tx_playlist_subtitle'),
            image: selectedItemRef.current?.cover,
          }}
        />
      )}
      {createModalVisible && (
        <ConfirmAlert
          ref={createModalRef}
          onConfirm={handleCreatePlaylist}
          onHide={() => setCreateModalVisible(false)}
          title={t('playlist_create_action')}
        >
          <Input
            value={newPlaylistName}
            onChangeText={setNewPlaylistName}
            placeholder={t('playlist_name_placeholder')}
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
