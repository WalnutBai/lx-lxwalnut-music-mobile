import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { BackHandler, FlatList, Keyboard, RefreshControl, StyleSheet, View } from 'react-native'
import ListItem from './ListItem'
import PlaylistEditModal, { type PlaylistEditModalType } from './PlaylistEditModal'
import wyApi from '@/utils/musicSdk/wy/user'
import { useWySubscribedPlaylists, useWyUid } from '@/store/user/hook'
import { type SubscribedPlaylistInfo } from '@/store/user/state'
import { setWySubscribedPlaylists, removeWySubscribedPlaylist } from '@/store/user/action'
import { setPlaylistTitle } from '@/core/common'
import { toast, confirmDialog } from '@/utils/tools'
import { useTheme } from '@/store/theme/hook'
import { useSettingValue } from '@/store/setting/hook'
import Menu, { type MenuType, type Position } from '@/components/common/Menu'
import SonglistDetail from '../../../SonglistDetail'
import { type ListInfoItem } from '@/store/songlist/state'
import { registerOnlinePlaylistBackHandler } from '@/utils/onlinePlaylistBackState'

type PlaylistListProps = {
  hiddenPlaylistId?: string | number
}

export default memo(({ hiddenPlaylistId }: PlaylistListProps) => {
  const playlists = useWySubscribedPlaylists()
  const uid = useWyUid()
  const cookie = useSettingValue('common.wy_cookie') as string
  const theme = useTheme()
  const [loading, setLoading] = useState(true)
  const [selectedPlaylist, setSelectedPlaylist] = useState<ListInfoItem | null>(null)
  const [menuVisible, setMenuVisible] = useState(false)
  const menuRef = useRef<MenuType>(null)
  const selectedItemRef = useRef<SubscribedPlaylistInfo | null>(null)
  const playlistEditModalRef = useRef<PlaylistEditModalType>(null)
  const selectedPlaylistRef = useRef(selectedPlaylist)
  selectedPlaylistRef.current = selectedPlaylist

  const visiblePlaylists = useMemo(
    () =>
      playlists.filter(
        (playlist) => hiddenPlaylistId == null || String(playlist.id) !== String(hiddenPlaylistId)
      ),
    [hiddenPlaylistId, playlists]
  )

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
        setPlaylistTitle('我的歌单')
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
  }, [])

  const handleItemPress = useCallback(
    (item: SubscribedPlaylistInfo) => {
      setSelectedPlaylist(toListInfo(item))
    },
    [toListInfo]
  )

  const handleDetailBack = useCallback(() => {
    setSelectedPlaylist(null)
    setPlaylistTitle('我的歌单')
  }, [])

  if (!cookie) return null
  if (selectedPlaylist) {
    return (
      <SonglistDetail
        info={selectedPlaylist}
        onBack={handleDetailBack}
        showPlaylistTitle
        playlistTitleFallback="我的歌单"
        initialScrollToInfo={null}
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
          menus={[
            { action: 'edit', label: '编辑' },
            { action: 'delete', label: '删除' },
          ]}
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
