import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { BackHandler, FlatList, Keyboard, RefreshControl, StyleSheet, View } from 'react-native'
import ListItem from './ListItem'
import PlaylistEditModal, { type PlaylistEditModalType } from './PlaylistEditModal'
import wyApi from '@/utils/musicSdk/wy/user'
import { useWySubscribedPlaylists, useWyUid } from '@/store/user/hook'
import { type SubscribedPlaylistInfo } from '@/store/user/state'
import { setWySubscribedPlaylists, removeWySubscribedPlaylist } from '@/store/user/action'
import { toast, confirmDialog } from '@/utils/tools'
import { useTheme } from '@/store/theme/hook'
import { useSettingValue } from '@/store/setting/hook'
import { LIST_IDS } from '@/config/constant'
import { useBottomPlayerSafePadding } from '@/hooks/useBottomPlayerSafePadding'
import playerState from '@/store/player/state'
import listState from '@/store/list/state'
import { peekJumpIntent, takeJumpIntent, getPlayingMusicInfo } from '@/core/jumpIntent'
import Menu, { type MenuType, type Position } from '@/components/common/Menu'
import SonglistDetail from '../../../SonglistDetail'
import { type ListInfoItem } from '@/store/songlist/state'
import { registerOnlinePlaylistBackHandler } from '@/utils/onlinePlaylistBackState'

type PlaylistListProps = {
  /** created = 自建歌单（我的歌单），collected = 收藏歌单。与 QQ / 酷狗的歌单分离保持一致 */
  mode?: 'created' | 'collected'
  hiddenPlaylistId?: string | number
}

/** 收藏歌单判定：网易 user/playlist 把自建与收藏混在一个列表里返回，
 *  收藏项的特征是 subscribed === true，或创建者不是当前账号（userId != 我的 uid）。 */
export const isCollectedWyPlaylist = (
  item: SubscribedPlaylistInfo,
  uid: string | null
): boolean => {
  if (item.subscribed === true) return true
  if (!uid) return false
  return String(item.userId) !== uid
}

export default memo(({ mode = 'created', hiddenPlaylistId }: PlaylistListProps) => {
  const playlists = useWySubscribedPlaylists()
  const uid = useWyUid()
  const cookie = useSettingValue('common.wy_cookie') as string
  const theme = useTheme()
  const bottomSafePadding = useBottomPlayerSafePadding()
  const [loading, setLoading] = useState(true)
  const [selectedPlaylist, setSelectedPlaylist] = useState<ListInfoItem | null>(null)
  const [menuVisible, setMenuVisible] = useState(false)
  const menuRef = useRef<MenuType>(null)
  const selectedItemRef = useRef<SubscribedPlaylistInfo | null>(null)
  const playlistEditModalRef = useRef<PlaylistEditModalType>(null)
  const selectedPlaylistRef = useRef(selectedPlaylist)
  selectedPlaylistRef.current = selectedPlaylist

  const visiblePlaylists = useMemo(() => {
    const scoped =
      mode === 'collected'
        ? playlists.filter((playlist) => isCollectedWyPlaylist(playlist, uid))
        : playlists.filter((playlist) => !isCollectedWyPlaylist(playlist, uid))
    // 「我喜欢」只在「我的歌单」里隐藏（首页有独立卡片）；收藏列表本来就不含它
    if (mode === 'collected' || hiddenPlaylistId == null) return scoped
    return scoped.filter(
      (playlist) => String(playlist.id) !== String(hiddenPlaylistId)
    )
  }, [mode, uid, hiddenPlaylistId, playlists])

  const refreshPlaylists = useCallback(() => {
    if (!cookie || !uid) {
      setLoading(false)
      setWySubscribedPlaylists([])
      return
    }
    setLoading(true)
    wyApi
      .getUserPlaylists(uid, cookie)
      .then(setWySubscribedPlaylists)
      .catch((err: unknown) =>
        toast(`刷新歌单失败: ${err instanceof Error ? err.message : String(err)}`)
      )
      .finally(() => setLoading(false))
  }, [cookie, uid])

  useEffect(() => {
    if (!cookie || !uid) {
      setLoading(false)
      setWySubscribedPlaylists([])
      return
    }
    if (playlists.length) {
      setLoading(false)
      return
    }
    refreshPlaylists()
  }, [cookie, uid, playlists.length, refreshPlaylists])

  useEffect(
    () =>
      registerOnlinePlaylistBackHandler('wy-playlist-detail', 100, () => {
        if (!selectedPlaylistRef.current) return false
        setSelectedPlaylist(null)
        return true
      }),
    []
  )

  const toListInfo = useCallback(
    (item: SubscribedPlaylistInfo): ListInfoItem => ({
      id: String(item.id),
      name: item.name,
      author: '',
      img: item.coverImgUrl,
      desc: item.description,
      source: 'wy',
      userId: item.userId,
      total: item.trackCount,
    }),
    []
  )

  const handleMenuPress = useCallback((item: SubscribedPlaylistInfo, position: Position) => {
    selectedItemRef.current = item
    setMenuVisible(true)
    requestAnimationFrame(() => menuRef.current?.show(position))
  }, [])

  const handleMenuAction = useCallback(({ action }: { action: string }) => {
    setMenuVisible(false)
    const item = selectedItemRef.current
    if (!item) return
    if (action === 'unsub') {
      confirmDialog({
        message: `确定要取消收藏歌单"${item.name}"吗？`,
        confirmButtonText: '取消收藏',
      }).then(async (confirmed) => {
        if (!confirmed) return
        try {
          await wyApi.subPlaylist(item.id, false)
          toast('已取消收藏')
          refreshPlaylists()
        } catch (err: unknown) {
          toast(`取消收藏失败: ${err instanceof Error ? err.message : String(err)}`)
        }
      })
      return
    }
    if (action === 'edit') {
      playlistEditModalRef.current?.show({
        id: String(item.id),
        name: item.name,
        desc: item.description || '',
      })
      return
    }
    if (action !== 'delete') return
    confirmDialog({
      message: `确定要删除歌单"${item.name}"吗？`,
      confirmButtonText: '删除',
    }).then(async (confirmed) => {
      if (!confirmed) return
      try {
        await wyApi.deletePlaylist(item.id)
        removeWySubscribedPlaylist(item.id)
        toast('删除成功')
      } catch (err: unknown) {
        toast(`删除失败: ${err instanceof Error ? err.message : String(err)}`)
      }
    })
  }, [refreshPlaylists])

  // 长按定位打开的歌单详情需要滚到正在播放的歌；手动点开时为 null
  const [detailScrollInfo, setDetailScrollInfo] = useState<LX.Music.MusicInfoOnline | null>(null)

  const openPlaylist = useCallback(
    (item: SubscribedPlaylistInfo, scrollInfo: LX.Music.MusicInfoOnline | null) => {
      setDetailScrollInfo(scrollInfo)
      setSelectedPlaylist(toListInfo(item))
    },
    [toListInfo]
  )

  const handleItemPress = useCallback(
    (item: SubscribedPlaylistInfo) => openPlaylist(item, null),
    [openPlaylist]
  )

  const handleDetailBack = useCallback(() => {
    setSelectedPlaylist(null)
  }, [])

  const handleJumpPosition = useCallback((): boolean => {
    let listId = playerState.playMusicInfo.listId
    if (listId === LIST_IDS.TEMP) listId = listState.tempListMeta.id
    if (!listId || !listId.startsWith('wy__')) return false

    const wyPlaylistId = listId.replace('wy__', '')
    const target = playlists.find((p) => String(p.id) === wyPlaylistId)
    if (!target) return false

    requestAnimationFrame(() => {
      openPlaylist(target, getPlayingMusicInfo() as LX.Music.MusicInfoOnline | null)
    })
    return true
  }, [playlists, openPlaylist])

  // 长按定位：本页是被「跳转意图」带进来的，但歌单数据是异步拉的，
  // 挂载那一刻可能还没有数据，所以数据到达后要补一次。
  const jumpPendingRef = useRef(false)

  useEffect(() => {
    const intent = peekJumpIntent()
    if (intent?.source === 'wy' && intent.kind === 'songlist' && intent.id) {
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
    if (playlists.length === 0) return
    jumpPendingRef.current = false
    if (!handleJumpPosition()) toast('该歌单不在你的歌单列表中')
  }, [playlists, handleJumpPosition])

  if (!cookie) return null
  if (selectedPlaylist) {
    return (
      <SonglistDetail
        info={selectedPlaylist}
        onBack={handleDetailBack}
        initialScrollToInfo={detailScrollInfo}
      />
    )
  }

  return (
    <View style={{ flex: 1 }}>
      <FlatList
        key="playlist-list"
        onScrollBeginDrag={Keyboard.dismiss}
        data={visiblePlaylists}
        renderItem={({ item }) => (
          <ListItem item={item} onPress={handleItemPress} onMenuPress={handleMenuPress} />
        )}
        keyExtractor={(item) => String(item.id)}
        contentContainerStyle={{ paddingBottom: bottomSafePadding }}
        refreshControl={
          <RefreshControl
            colors={[theme['c-primary']]}
            refreshing={loading}
            onRefresh={refreshPlaylists}
          />
        }
      />
      {menuVisible ? (
        <Menu
          ref={menuRef}
          menus={
            mode === 'collected'
              ? [{ action: 'unsub', label: '取消收藏' }]
              : [
                  { action: 'edit', label: '编辑' },
                  { action: 'delete', label: '删除' },
                ]
          }
          onPress={handleMenuAction}
          onHide={() => setMenuVisible(false)}
          presentation="sheet"
          actionSheetInfo={{
            title: selectedItemRef.current?.name ?? '歌单',
            subtitle: '网易云歌单',
            image: selectedItemRef.current?.coverImgUrl,
          }}
        />
      ) : null}
      <PlaylistEditModal ref={playlistEditModalRef} />
    </View>
  )
})

const styles = StyleSheet.create({})
