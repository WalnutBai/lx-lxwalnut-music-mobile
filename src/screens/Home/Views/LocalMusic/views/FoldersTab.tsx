import { useCallback, useMemo, useRef, useState } from 'react'
import { FlatList, RefreshControl, StyleSheet, View } from 'react-native'
import { useBottomPlayerSafePadding } from '@/hooks/useBottomPlayerSafePadding'
import Text from '@/components/common/Text'
import Menu, { type Menus, type MenuType, type Position } from '@/components/common/Menu'
import { useTheme } from '@/store/theme/hook'
import { useI18n } from '@/lang'
import { confirmDialog, toast } from '@/utils/tools'
import FolderRow from '../components/FolderRow'
import DetailSongList from './DetailSongList'
import { scanFolder, blockFolder } from '../store'
import type { LocalFolder, LocalSong } from '../types'

export default ({
  songs,
  sortOrder,
  refreshing,
  onRefresh,
}: {
  songs: LocalSong[]
  sortOrder: 'asc' | 'desc'
  refreshing: boolean
  onRefresh: () => void
}) => {
  const theme = useTheme()
  const bottomSafePadding = useBottomPlayerSafePadding()
  const t = useI18n()
  const menuRef = useRef<MenuType>(null)
  const [menuFolder, setMenuFolder] = useState<LocalFolder | null>(null)
  const [detail, setDetail] = useState<{ title: string; folderPath: string } | null>(null)

  const folders = useMemo(() => {
    const map = new Map<string, LocalFolder>()
    for (const s of songs) {
      let f = map.get(s.folder)
      if (!f) {
        const seg = s.folder.split('/').filter(Boolean)
        f = { path: s.folder, name: seg[seg.length - 1] ?? s.folder, songCount: 0 }
        map.set(s.folder, f)
      }
      f.songCount++
    }
    const list = [...map.values()]
    list.sort((a, b) => a.name.localeCompare(b.name))
    if (sortOrder === 'desc') list.reverse()
    return list
  }, [songs, sortOrder])

  const handleOpen = useCallback((folder: LocalFolder) => {
    setDetail({ title: folder.name, folderPath: folder.path })
  }, [])

  const detailSongs = useMemo(
    () => (detail ? songs.filter((s) => s.folder === detail.folderPath) : []),
    [detail, songs]
  )

  const menus: Menus = useMemo(
    () => [
      { action: 'scan', label: t('local_music_scan_folder_menu') },
      { action: 'block', label: t('local_music_block_folder_menu') },
    ],
    [t]
  )
  const handleShowMenu = useCallback((folder: LocalFolder, position: Position) => {
    setMenuFolder(folder)
    menuRef.current?.show(position)
  }, [])
  const handleMenuPress = useCallback(
    async (menu: { action: string }) => {
      if (!menuFolder) return
      if (menu.action === 'scan') {
        const outcome = await scanFolder(menuFolder.path)
        setMenuFolder(null)
        if (outcome.denied) toast(t('local_music_need_storage_permission_tip'), 'long')
        else if (outcome.queued) toast(t('local_music_scan_folder_queued'), 'long')
        else if (outcome.added > 0)
          toast(t('local_music_scan_folder_done', { count: outcome.added }), 'long')
        else toast(t('local_music_scan_folder_empty'))
        return
      }
      if (menu.action !== 'block') return
      void confirmDialog({
        message: t('local_music_block_confirm', { folder: menuFolder.path }),
        confirmButtonText: t('local_music_block_confirm_btn'),
        cancelButtonText: t('cancel'),
      }).then(async (ok) => {
        if (!ok) return
        const removed = await blockFolder(menuFolder.path)
        setMenuFolder(null)
        if (removed > 0) {
          toast(t('local_music_block_success', { count: removed }), 'long')
        } else {
          toast(t('local_music_block_success_empty'))
        }
      })
    },
    [menuFolder, t]
  )

  const renderItem = useCallback(
    ({ item }: { item: LocalFolder }) => (
      <FolderRow
        folder={item}
        onPress={() => handleOpen(item)}
        onShowMenu={(position) => handleShowMenu(item, position)}
      />
    ),
    [handleShowMenu, handleOpen]
  )

  const emptyComponent = useMemo(
    () => (
      <View style={{ alignItems: 'center', paddingTop: 60 }}>
        <Text color={theme['c-font-label']} size={14}>
          {t('local_music_empty_folders')}
        </Text>
      </View>
    ),
    [theme, t]
  )

  return (
    <View style={{ flex: 1 }}>
      <View style={{ flex: 1, opacity: detail ? 0 : 1 }} pointerEvents={detail ? 'none' : 'auto'}>
        <FlatList
          scrollEventThrottle={16}
          data={folders}
          keyExtractor={(folder) => folder.path}
          renderItem={renderItem}
          contentContainerStyle={{ paddingHorizontal: 12, paddingBottom: bottomSafePadding }}
          ListEmptyComponent={emptyComponent}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
        />
      </View>
      <Menu ref={menuRef} menus={menus} onPress={handleMenuPress} />
      {detail ? (
        <View style={StyleSheet.absoluteFill}>
          <DetailSongList title={detail.title} songs={detailSongs} onBack={() => setDetail(null)} />
        </View>
      ) : null}
    </View>
  )
}
