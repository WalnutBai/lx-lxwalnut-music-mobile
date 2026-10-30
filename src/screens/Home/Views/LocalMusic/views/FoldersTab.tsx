// 文件夹 Tab：按文件目录分组展示含音频的文件夹（对齐 WebDAV 文件夹列表布局）
// 点击文件夹 → 同屏切换详情（与 App 全局一致：视图切换而非 push 新屏幕）；列表常驻挂载，
// 详情打开时仅隐藏（保留滚动位置，返回不重置），详情透明背景继承上一级 PageContent 不透底
// 行右侧三点菜单：扫描（单独热更新该文件夹）/ 加入排除列表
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
  refreshing,
  onRefresh,
}: {
  songs: LocalSong[]
  /** 下拉刷新（更新软件自身下载目录） */
  refreshing: boolean
  onRefresh: () => void
}) => {
  const theme = useTheme()
  const bottomSafePadding = useBottomPlayerSafePadding()
  // Dock 滚动折叠（X3）：只转发纵向滚动；无 Provider 时返回 undefined，零开销
  // Dock 折叠已删除（2026-10-30），原先为折叠接的 onScroll 转发一并移除
  const t = useI18n()
  // 三点菜单
  const menuRef = useRef<MenuType>(null)
  const [menuFolder, setMenuFolder] = useState<LocalFolder | null>(null)
  // 详情视图：点文件夹切到该文件夹歌曲列表（同屏条件渲染，与 NewListUI→MusicList 一致）
  const [detail, setDetail] = useState<{ title: string; songs: LocalSong[] } | null>(null)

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

  // 点击文件夹 → 切到该文件夹歌曲详情列表（同屏视图切换，卸载列表、由详情列表接管）
  const handleOpen = useCallback(
    (folder: LocalFolder) => {
      setDetail({ title: folder.name, songs: songs.filter((s) => s.folder === folder.path) })
    },
    [songs]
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
      {/* 列表常驻挂载：详情打开时仅隐藏（透明度 + 禁用触摸），保留原生滚动位置；
          详情以绝对覆盖层替换显示，透明背景继承 PageContent，无视图叠加透底 */}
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
      {/* 文件夹三点菜单 */}
      <Menu ref={menuRef} menus={menus} onPress={handleMenuPress} />
      {detail ? (
        <View style={StyleSheet.absoluteFill}>
          <DetailSongList
            title={detail.title}
            songs={detail.songs}
            onBack={() => setDetail(null)}
          />
        </View>
      ) : null}
    </View>
  )
}
