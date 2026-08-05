// 文件夹 Tab：按文件目录分组展示含音频的文件夹（对齐 WebDAV 文件夹列表布局）
// 点击文件夹进入内部歌曲列表（详情页无「全部播放」按钮）
// 行右侧三点菜单：扫描（单独热更新该文件夹）/ 加入排除列表
import { useCallback, useMemo, useRef, useState } from 'react'
import { FlatList, RefreshControl, View } from 'react-native'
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
  refreshing,
  onRefresh,
}: {
  songs: LocalSong[]
  /** 下拉刷新（更新软件自身下载目录） */
  refreshing: boolean
  onRefresh: () => void
}) => {
  const theme = useTheme()
  const t = useI18n()
  const [activeFolder, setActiveFolder] = useState<LocalFolder | null>(null)
  // 三点菜单
  const menuRef = useRef<MenuType>(null)
  const [menuFolder, setMenuFolder] = useState<LocalFolder | null>(null)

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
    return [...map.values()]
  }, [songs])

  const folderSongs = useMemo(
    () => (activeFolder ? songs.filter((s) => s.folder === activeFolder.path) : []),
    [activeFolder, songs]
  )

  // 文件夹菜单：扫描（热更新）/ 加入排除列表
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
        // 单独扫描该文件夹（热更新，无需全量重扫）：新增歌曲追加进曲库
        const n = await scanFolder(menuFolder.path)
        setMenuFolder(null)
        if (n > 0) toast(t('local_music_scan_folder_done', { count: n }), 'long')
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
        onPress={() => setActiveFolder(item)}
        onShowMenu={(position) => handleShowMenu(item, position)}
      />
    ),
    [handleShowMenu]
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

  if (activeFolder) {
    return (
      <DetailSongList
        title={activeFolder.name}
        songs={folderSongs}
        onBack={() => setActiveFolder(null)}
      />
    )
  }

  return (
    <View style={{ flex: 1 }}>
      <FlatList
        data={folders}
        keyExtractor={(folder) => folder.path}
        renderItem={renderItem}
        contentContainerStyle={{ paddingHorizontal: 12 }}
        ListEmptyComponent={emptyComponent}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
      />
      {/* 文件夹三点菜单 */}
      <Menu ref={menuRef} menus={menus} onPress={handleMenuPress} />
    </View>
  )
}
