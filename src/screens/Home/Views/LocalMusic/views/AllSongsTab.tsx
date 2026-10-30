// 全部歌曲 Tab —— 完全复刻「我的列表」交互：
// 工具（排序 / 正序倒序 / 封面-序号切换 / 去重）已上移到顶部设置下拉面板（index.tsx），本页通过 props 接收状态
// 搜索框常驻在顶部 Tab 栏区域（index.tsx），本页通过 searchKeyword prop 过滤；列表管理=顶部批量操作工具栏（全选/批量删除/批量编辑/退出）
// 单曲更多菜单（复用 Menu 组件）含「文件信息 / 本地删除」；点击单曲自动载入当前列表为播放队列
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { FlatList, RefreshControl, StyleSheet, View } from 'react-native'
import { useBottomPlayerSafePadding } from '@/hooks/useBottomPlayerSafePadding'
import Text from '@/components/common/Text'
import Button from '@/components/common/Button'
import Modal, { type ModalType } from '@/components/common/Modal'
import Menu, { type Menus, type MenuType, type Position } from '@/components/common/Menu'
import InputItem from '@/screens/Home/Views/Setting/components/InputItem'
import MetadataEditModal, {
  type MetadataEditType,
  type MetadataEditProps,
} from '@/components/MetadataEditModal'
import { useTheme } from '@/store/theme/hook'
import { usePlayMusicInfo } from '@/store/player/hook'
import { useI18n } from '@/lang'
import { confirmDialog, toast } from '@/utils/tools'
import { removeSongs, updateSongsMeta, deleteLocalSongs } from '../store'
import { type LocalMusicSortType } from '../config'
import LocalSongRow, { ITEM_HEIGHT } from '../components/LocalSongRow'
import FileInfoModal, { type FileInfoModalType } from '../components/FileInfoModal'
import { playSongs, toMusicInfo } from '../utils'
import type { LocalSong } from '../types'
import playerState from '@/store/player/state'
import type { MutableRefObject } from 'react'
import { addTempPlayList } from '@/core/player/tempPlayList'
import { useHorizontalMode, useWindowSize } from '@/utils/hooks'
import { getPageScale } from '@/utils/pixelRatio'
import { useFontSize } from '@/store/common/hook'
import { LIST_ITEM_HEIGHT } from '@/config/constant'

export default ({
  songs,
  sortType,
  sortOrder,
  showIndex,
  searchKeyword,
  refreshing,
  onRefresh,
  onSortTypeChange,
  onShowIndexChange,
  jumpRef,
}: {
  songs: LocalSong[]
  /** 排序方式（由顶部设置面板控制） */
  sortType: LocalMusicSortType
  /** 正序/倒序（由顶部设置面板控制） */
  sortOrder: 'asc' | 'desc'
  /** 封面/序号模式（由顶部设置面板控制） */
  showIndex: boolean
  /** 顶部常驻搜索框关键词 */
  searchKeyword: string
  /** 下拉刷新（更新软件自身下载目录） */
  refreshing: boolean
  onRefresh: () => void
  onSortTypeChange: (v: LocalMusicSortType) => void
  onShowIndexChange: () => void
  jumpRef?: MutableRefObject<string | null>
}) => {
  const theme = useTheme()
  const bottomSafePadding = useBottomPlayerSafePadding()
  // Dock 滚动折叠（X3）：只转发纵向滚动，折叠状态由 Dock 一侧持有；无 Provider（push 屏/旧布局）时原样返回 undefined，零开销
  // Dock 折叠已删除（2026-10-30），原先为折叠接的 onScroll 转发一并移除
  const t = useI18n()
  const playMusicInfo = usePlayMusicInfo()
  const isHorizontalMode = useHorizontalMode()
  const columnCount = isHorizontalMode ? 2 : 1
  // 整页等比（基准 = 用户手机横屏实测 869dp，见 getPageScale）：
  // 手机（≤869dp）k=1 行高/行内尺寸与原版逐像素一致；车机/投屏整页同乘 k
  const { width: windowW } = useWindowSize()
  const pageScale = getPageScale(windowW)
  const appFontSize = useFontSize()
  // k>1 时行高 = 设计高 × k × 应用字体倍率（与 FlatListUI 同一口径）；k=1 用原版 ITEM_HEIGHT
  const rowHeight =
    pageScale > 1 ? Math.round(LIST_ITEM_HEIGHT * pageScale * appFontSize) : ITEM_HEIGHT
  const [manage, setManage] = useState(false)
  const [selected, setSelected] = useState<Set<string>>(new Set())
  // 单曲更多菜单
  const menuRef = useRef<MenuType>(null)
  const [menuSong, setMenuSong] = useState<LocalSong | null>(null)
  // 批量编辑弹窗
  const batchModalRef = useRef<ModalType>(null)
  // FlatList 引用（用于长按跳转定位）
  const flatListRef = useRef<FlatList>(null)
  const [batchMeta, setBatchMeta] = useState({ name: '', singer: '', album: '' })

  const sortedSongs = useMemo(() => {
    const arr = [...songs]
    switch (sortType) {
      case 'name':
        arr.sort((a, b) => a.name.localeCompare(b.name))
        break
      case 'artist':
        arr.sort((a, b) => (a.singer || '').localeCompare(b.singer || ''))
        break
      case 'album':
        arr.sort((a, b) => a.albumKey.localeCompare(b.albumKey))
        break
      case 'duration':
        arr.sort((a, b) => a.duration - b.duration)
        break
      case 'time':
        // 按文件最后修改时间从新到旧（ctime 毫秒时间戳，越大越新）
        arr.sort((a, b) => b.ctime - a.ctime)
        break
    }
    // 倒序：整体反转
    if (sortOrder === 'desc') arr.reverse()
    return arr
  }, [songs, sortType, sortOrder])

  // 顶部搜索框过滤：仅匹配当前列表的 歌名/歌手/专辑
  const filteredSongs = useMemo(() => {
    if (!searchKeyword) return sortedSongs
    const kw = searchKeyword.toLowerCase()
    return sortedSongs.filter((s) =>
      [s.name, s.singer, s.album].some((v) => (v || '').toLowerCase().includes(kw))
    )
  }, [sortedSongs, searchKeyword])

  const allSelected = filteredSongs.length > 0 && selected.size === filteredSongs.length

  const handlePlay = useCallback(
    (index: number) => {
      // 点击单曲 → 自动把当前列表（含搜索结果过滤）载入播放队列
      void playSongs(filteredSongs, index)
    },
    [filteredSongs]
  )

  // 长按某首音乐 → 进入列表管理模式（替代原「列表管理」按钮）
  const handleLongPress = useCallback((song: LocalSong) => {
    setManage(true)
    setSelected(new Set([song.id]))
  }, [])

  const toggleSelect = useCallback((id: string) => {
    setSelected((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }, [])

  // 全选 / 取消全选（基于当前过滤列表）
  const handleSelectAll = useCallback(() => {
    setSelected((prev) =>
      prev.size === filteredSongs.length && filteredSongs.length > 0
        ? new Set()
        : new Set(filteredSongs.map((s) => s.id))
    )
  }, [filteredSongs])

  const handleRemove = useCallback(() => {
    if (!selected.size) {
      toast(t('local_music_manage_empty_tip'), 'long')
      return
    }
    void removeSongs([...selected]).then(() => {
      toast(t('local_music_remove_success_tip'))
      setSelected(new Set())
      setManage(false)
    })
  }, [selected, t])

  // 批量编辑：打开编辑面板
  const handleOpenBatchEdit = useCallback(() => {
    if (!selected.size) {
      toast(t('local_music_manage_empty_tip'), 'long')
      return
    }
    setBatchMeta({ name: '', singer: '', album: '' })
    batchModalRef.current?.setVisible(true)
  }, [selected, t])

  // 批量编辑：确认生效（留空字段不修改）
  const handleBatchConfirm = useCallback(async () => {
    const meta = {
      name: batchMeta.name.trim(),
      singer: batchMeta.singer.trim(),
      album: batchMeta.album.trim(),
    }
    if (!meta.name && !meta.singer && !meta.album) {
      toast(t('local_music_batch_edit_empty'), 'long')
      return
    }
    await updateSongsMeta([...selected], meta)
    toast(t('local_music_batch_edit_success'))
    batchModalRef.current?.setVisible(false)
    setSelected(new Set())
    setManage(false)
  }, [batchMeta, selected, t])

  // 单曲更多菜单：文件信息 / 本地删除
  const fileInfoModalRef = useRef<FileInfoModalType>(null)
  const menus: Menus = useMemo(
    () => [
      { action: 'playLater', label: t('play_later') },
      { action: 'editMetadata', label: t('edit_metadata') },
      { action: 'fileInfo', label: t('local_music_view_file_info') },
      { action: 'remove', label: t('local_music_delete_local') },
    ],
    [t]
  )
  const handleShowMenu = useCallback((song: LocalSong, position: Position) => {
    setMenuSong(song)
    menuRef.current?.show(position)
  }, [])
  // 编辑标签
  const metadataEditRef = useRef<MetadataEditType>(null)
  const editTargetRef = useRef<LocalSong | null>(null)
  const handleUpdateMetadata = useCallback<MetadataEditProps['onUpdate']>((info) => {
    const song = editTargetRef.current
    if (!song) return
    editTargetRef.current = null
    void updateSongsMeta([song.id], { name: info.name, singer: info.singer, album: info.albumName })
  }, [])
  const handleMenuPress = useCallback(
    (menu: { action: string }) => {
      if (menu.action === 'playLater' && menuSong) {
        addTempPlayList([{ listId: null, musicInfo: toMusicInfo(menuSong) }])
        toast('已添加到稍后播放')
      } else if (menu.action === 'editMetadata' && menuSong) {
        editTargetRef.current = menuSong
        metadataEditRef.current?.show(menuSong.path)
      } else if (menu.action === 'fileInfo' && menuSong) {
        fileInfoModalRef.current?.show(menuSong)
      } else if (menu.action === 'remove' && menuSong) {
        // 本地删除：确认后真正删除本地文件，删除成功才从曲库移除
        void confirmDialog({
          message: t('local_music_delete_local_confirm', { name: menuSong.name }),
          confirmButtonText: t('local_music_delete_local_btn'),
          cancelButtonText: t('cancel'),
        }).then(async (ok) => {
          if (!ok) return
          const n = await deleteLocalSongs([menuSong.id])
          if (n > 0) toast(t('local_music_delete_local_success'))
          else toast(t('local_music_delete_local_failed'), 'long')
        })
      }
    },
    [menuSong, t]
  )

  const getItemLayout = useCallback(
    (_, index: number) => ({ length: rowHeight, offset: rowHeight * index, index }),
    [rowHeight]
  )

  // 滚动到正在播放的歌曲
  const scrollToMusic = useCallback(
    (musicId: string) => {
      const index = filteredSongs.findIndex((s) => s.id === musicId)
      if (index < 0) return
      try {
        flatListRef.current?.scrollToIndex({ index, animated: true, viewPosition: 0.5 })
      } catch {
        // 100ms 内列表可能因过滤/扫描而变化，索引越界时降级为不滚动而非崩溃
      }
    },
    [filteredSongs]
  )

  // 挂载时检查是否有待跳转的歌曲ID（从其他Tab切换过来时触发）
  useEffect(() => {
    if (!jumpRef?.current) return
    const musicId = jumpRef.current
    jumpRef.current = null
    const timer = setTimeout(() => scrollToMusic(musicId), 100)
    return () => clearTimeout(timer)
  }, [jumpRef, scrollToMusic])

  // 已挂载时直接监听跳转事件
  useEffect(() => {
    const handleJumpPosition = () => {
      const rawMusicInfo = playerState.playMusicInfo.musicInfo
      const musicInfo =
        rawMusicInfo && 'progress' in rawMusicInfo ? rawMusicInfo.metadata.musicInfo : rawMusicInfo
      if (!musicInfo) return
      // 延迟一帧确保列表已渲染
      requestAnimationFrame(() => scrollToMusic(musicInfo.id))
    }
    global.app_event.on('jumpLocalPosition', handleJumpPosition)
    return () => {
      global.app_event.off('jumpLocalPosition', handleJumpPosition)
    }
  }, [scrollToMusic])

  const renderItem = useCallback(
    ({ item, index }: { item: LocalSong; index: number }) => (
      <LocalSongRow
        song={item}
        active={!manage && playMusicInfo?.id === item.id}
        manage={manage}
        checked={selected.has(item.id)}
        showIndex={showIndex}
        index={index}
        width={isHorizontalMode ? '50%' : '100%'}
        pageScale={pageScale}
        rowHeight={pageScale > 1 ? rowHeight : undefined}
        onPress={() => {
          if (manage) toggleSelect(item.id)
          else handlePlay(index)
        }}
        onLongPress={() => handleLongPress(item)}
        onToggleSelect={() => toggleSelect(item.id)}
        onShowMenu={(position) => handleShowMenu(item, position)}
      />
    ),
    [
      manage,
      selected,
      toggleSelect,
      handlePlay,
      handleLongPress,
      playMusicInfo,
      showIndex,
      handleShowMenu,
      isHorizontalMode,
      pageScale,
      rowHeight,
    ]
  )

  const header = useMemo(
    () =>
      manage ? (
        // 批量操作工具栏（进入列表管理模式后替代顶部操作栏）
        <View style={styles.manageToolbar}>
          <Button style={styles.toolBtn} onPress={handleSelectAll}>
            <Text color={theme['c-font']} size={13}>
              {allSelected ? t('local_music_cancel_select_all') : t('local_music_select_all')}
            </Text>
          </Button>
          <Text size={13} color={theme['c-font']}>
            {t('local_music_selected_count', { count: selected.size })}
          </Text>
          <View style={{ flex: 1 }} />
          <Button style={styles.toolBtn} onPress={handleOpenBatchEdit}>
            <Text color={theme['c-button-font']} size={13}>
              {t('local_music_batch_edit')}
            </Text>
          </Button>
          <Button style={styles.toolBtn} onPress={handleRemove}>
            <Text color="#e5484d" size={13}>
              {t('local_music_remove_selected')}
            </Text>
          </Button>
          <Button style={styles.toolBtn} onPress={() => setManage(false)}>
            <Text color={theme['c-button-font']} size={13}>
              {t('list_select_cancel')}
            </Text>
          </Button>
        </View>
      ) : null,
    [
      manage,
      allSelected,
      selected.size,
      theme,
      t,
      handleSelectAll,
      handleOpenBatchEdit,
      handleRemove,
    ]
  )

  const emptyComponent = useMemo(
    () => (
      <View style={{ alignItems: 'center', paddingTop: 60, paddingHorizontal: 30 }}>
        <Text color={theme['c-font-label']} size={14} style={{ textAlign: 'center' }}>
          {searchKeyword ? t('local_music_search_empty') : t('local_music_empty_all')}
        </Text>
      </View>
    ),
    [theme, t, searchKeyword]
  )

  return (
    <View style={{ flex: 1 }}>
      {/* 管理模式：顶部批量操作工具栏（搜索框已常驻在顶部 Tab 栏区域，此处不再渲染） */}
      {header}
      <FlatList
        key={`local_songs_${columnCount}`}
        ref={flatListRef}

        scrollEventThrottle={16}
        data={filteredSongs}
        keyExtractor={(song) => song.id}
        renderItem={renderItem}
        numColumns={columnCount}
        maxToRenderPerBatch={4}
        windowSize={8}
        removeClippedSubviews={true}
        initialNumToRender={12}
        getItemLayout={(_, index) => ({
          length: rowHeight,
          offset: rowHeight * Math.floor(index / columnCount),
          index,
        })}
        style={{ flex: 1 }}
        contentContainerStyle={{ paddingBottom: bottomSafePadding }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
        ListEmptyComponent={emptyComponent}
        extraData={manage ? selected : `${showIndex ? 1 : 0}_${playMusicInfo?.id ?? ''}`}
      />
      {/* 单曲更多菜单 */}
      <Menu
        ref={menuRef}
        menus={menus}
        onPress={handleMenuPress}
        presentation="sheet"
        musicInfo={menuSong ? toMusicInfo(menuSong) : null}
      />
      {/* 编辑标签弹窗 */}
      <MetadataEditModal ref={metadataEditRef} onUpdate={handleUpdateMetadata} />
      {/* 文件信息弹窗 */}
      <FileInfoModal ref={fileInfoModalRef} />
      {/* 批量编辑弹窗 */}
      <Modal ref={batchModalRef} animationType="fade" transparent bgColor="rgba(0,0,0,0.5)">
        <View style={styles.batchModalWrap}>
          <View
            style={{ ...styles.batchModalCard, backgroundColor: theme['c-content-background'] }}
          >
            <Text size={15} color={theme['c-font']} style={styles.batchModalTitle}>
              {t('local_music_batch_edit_title')}
            </Text>
            <InputItem
              label={t('local_music_batch_edit_name')}
              value={batchMeta.name}
              onChanged={(text, callback) => {
                callback(text)
                setBatchMeta((m) => ({ ...m, name: text }))
              }}
            />
            <InputItem
              label={t('local_music_batch_edit_singer')}
              value={batchMeta.singer}
              onChanged={(text, callback) => {
                callback(text)
                setBatchMeta((m) => ({ ...m, singer: text }))
              }}
            />
            <InputItem
              label={t('local_music_batch_edit_album')}
              value={batchMeta.album}
              onChanged={(text, callback) => {
                callback(text)
                setBatchMeta((m) => ({ ...m, album: text }))
              }}
            />
            <View style={styles.batchModalBtns}>
              <Button
                style={styles.batchModalBtn}
                onPress={() => batchModalRef.current?.setVisible(false)}
              >
                <Text color={theme['c-font']}>{t('cancel')}</Text>
              </Button>
              <Button style={styles.batchModalBtn} onPress={() => void handleBatchConfirm()}>
                <Text color={theme['c-button-font']}>{t('confirm')}</Text>
              </Button>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  )
}

const styles = StyleSheet.create({
  manageToolbar: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 10,
    paddingTop: 4,
    paddingBottom: 4,
    gap: 10,
  },
  toolBtn: {
    paddingVertical: 5,
    paddingHorizontal: 9,
    borderRadius: 6,
  },
  batchModalWrap: {
    flex: 1,
    justifyContent: 'center',
    paddingHorizontal: 30,
  },
  batchModalCard: {
    borderRadius: 10,
    paddingHorizontal: 16,
    paddingTop: 14,
    paddingBottom: 12,
  },
  batchModalTitle: {
    marginBottom: 10,
    fontWeight: 'bold',
    textAlign: 'center',
  },
  batchModalBtns: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    marginTop: 12,
    gap: 10,
  },
  batchModalBtn: {
    paddingVertical: 6,
    paddingHorizontal: 16,
    borderRadius: 6,
  },
})
