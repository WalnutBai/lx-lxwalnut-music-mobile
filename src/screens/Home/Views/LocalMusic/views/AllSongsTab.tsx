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
import { type LocalMusicSortType, LOCAL_MUSIC_LIST_ID } from '../config'
import LocalSongRow, { ITEM_HEIGHT } from '../components/LocalSongRow'
import FileInfoModal, { type FileInfoModalType } from '../components/FileInfoModal'
import { playSongs, toMusicInfo } from '../utils'
import type { LocalSong } from '../types'
import type { MutableRefObject } from 'react'
import { addPlayLater } from '@/core/player/playLater'
import { toggleDislike, toggleFavorite } from '@/core/localRec'
import { skipCurrentIfDisliked } from '@/core/localRec/autoSkip'
import { useLocalDislikes, useLocalFavorites } from '@/core/localRec/hooks'
import { useHorizontalMode, useWindowSize } from '@/utils/hooks'
import { getPageScale } from '@/utils/pixelRatio'
import { useFontSize } from '@/store/common/hook'
import { LIST_ITEM_HEIGHT } from '@/config/constant'
import { getActiveNavId, registerListLocator } from '@/core/listLocator'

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
  sortType: LocalMusicSortType
  sortOrder: 'asc' | 'desc'
  showIndex: boolean
  searchKeyword: string
  refreshing: boolean
  onRefresh: () => void
  onSortTypeChange: (v: LocalMusicSortType) => void
  onShowIndexChange: () => void
  jumpRef?: MutableRefObject<string | null>
}) => {
  const theme = useTheme()
  const bottomSafePadding = useBottomPlayerSafePadding()
  const t = useI18n()
  const playMusicInfo = usePlayMusicInfo()
  const isHorizontalMode = useHorizontalMode()
  const columnCount = isHorizontalMode ? 2 : 1
  const { width: windowW } = useWindowSize()
  const pageScale = getPageScale(windowW)
  const appFontSize = useFontSize()
  const rowHeight =
    pageScale > 1 ? Math.round(LIST_ITEM_HEIGHT * pageScale * appFontSize) : ITEM_HEIGHT
  const [manage, setManage] = useState(false)
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const menuRef = useRef<MenuType>(null)
  const [menuSong, setMenuSong] = useState<LocalSong | null>(null)
  const batchModalRef = useRef<ModalType>(null)
  const flatListRef = useRef<FlatList>(null)
  const [batchMeta, setBatchMeta] = useState({ name: '', singer: '', album: '' })

  // null means the library has not been sorted yet: keeps the whole-library
  // localeCompare pass out of the render/commit frame of a page switch.
  const [sortedSongs, setSortedSongs] = useState<LocalSong[] | null>(null)

  useEffect(() => {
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
        arr.sort((a, b) => b.ctime - a.ctime)
        break
    }
    if (sortOrder === 'desc') arr.reverse()
    setSortedSongs(arr)
  }, [songs, sortType, sortOrder])

  const filteredSongs = useMemo(() => {
    if (sortedSongs == null) return []
    if (!searchKeyword) return sortedSongs
    const kw = searchKeyword.toLowerCase()
    return sortedSongs.filter((s) =>
      [s.name, s.singer, s.album].some((v) => (v || '').toLowerCase().includes(kw))
    )
  }, [sortedSongs, searchKeyword])

  const visibleIdSet = useMemo(() => new Set(filteredSongs.map((s) => s.id)), [filteredSongs])

  useEffect(() => {
    setSelected((prev) => {
      if (!prev.size) return prev
      let dropped = false
      const next = new Set<string>()
      for (const id of prev) {
        if (visibleIdSet.has(id)) next.add(id)
        else dropped = true
      }
      return dropped ? next : prev
    })
  }, [visibleIdSet])

  const allSelected = filteredSongs.length > 0 && filteredSongs.every((s) => selected.has(s.id))

  const handlePlay = useCallback(
    (index: number) => {
      void playSongs(filteredSongs, index)
    },
    [filteredSongs]
  )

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

  const handleSelectAll = useCallback(() => {
    setSelected(allSelected ? new Set() : new Set(filteredSongs.map((s) => s.id)))
  }, [allSelected, filteredSongs])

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

  const handleOpenBatchEdit = useCallback(() => {
    if (!selected.size) {
      toast(t('local_music_manage_empty_tip'), 'long')
      return
    }
    setBatchMeta({ name: '', singer: '', album: '' })
    batchModalRef.current?.setVisible(true)
  }, [selected, t])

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

  const fileInfoModalRef = useRef<FileInfoModalType>(null)
  const favorites = useLocalFavorites()
  const dislikes = useLocalDislikes()
  const menus: Menus = useMemo(
    () => [
      { action: 'playLater', label: t('play_later') },
      {
        action: 'fav',
        label:
          menuSong && favorites.includes(menuSong.id)
            ? t('local_music_menu_unfav')
            : t('local_music_menu_fav'),
      },
      {
        action: 'dislike',
        label:
          menuSong && dislikes.includes(menuSong.id)
            ? t('local_music_menu_undislike')
            : t('local_music_menu_dislike'),
      },
      { action: 'editMetadata', label: t('edit_metadata') },
      { action: 'fileInfo', label: t('local_music_view_file_info') },
      { action: 'remove', label: t('local_music_delete_local') },
    ],
    [t, menuSong, favorites, dislikes]
  )
  const handleShowMenu = useCallback((song: LocalSong, position: Position) => {
    setMenuSong(song)
    menuRef.current?.show(position)
  }, [])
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
        addPlayLater([toMusicInfo(menuSong)])
      } else if (menu.action === 'fav' && menuSong) {
        const added = toggleFavorite(menuSong.id)
        toast(t(added ? 'local_home_fav_added' : 'local_home_fav_removed'))
      } else if (menu.action === 'dislike' && menuSong) {
        const added = toggleDislike(menuSong.id)
        toast(t(added ? 'local_home_dislike_added' : 'local_home_dislike_removed'))
        if (added) skipCurrentIfDisliked(menuSong.id)
      } else if (menu.action === 'editMetadata' && menuSong) {
        editTargetRef.current = menuSong
        metadataEditRef.current?.show(menuSong.path)
      } else if (menu.action === 'fileInfo' && menuSong) {
        fileInfoModalRef.current?.show(menuSong)
      } else if (menu.action === 'remove' && menuSong) {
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

  const scrollToMusic = useCallback(
    (musicId: string) => {
      const index = filteredSongs.findIndex((s) => s.id === musicId)
      if (index < 0) return
      try {
        flatListRef.current?.scrollToIndex({ index, animated: true, viewPosition: 0.5 })
      } catch {}
    },
    [filteredSongs]
  )

  useEffect(() => {
    if (!jumpRef?.current) return
    const musicId = jumpRef.current
    jumpRef.current = null
    const timer = setTimeout(() => scrollToMusic(musicId), 100)
    return () => clearTimeout(timer)
  }, [jumpRef, scrollToMusic])

  useEffect(() => {
    return registerListLocator(LOCAL_MUSIC_LIST_ID, {
      navId: 'nav_local_music',
      isActive: () => getActiveNavId() === 'nav_local_music',
      scroll: (musicInfo) => {
        requestAnimationFrame(() => scrollToMusic(musicInfo.id))
      },
    })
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
        removeClippedSubviews={false}
        initialNumToRender={12}
        getItemLayout={(_, index) => ({
          length: rowHeight,
          offset: rowHeight * Math.floor(index / columnCount),
          index,
        })}
        style={{ flex: 1 }}
        contentContainerStyle={{ paddingBottom: bottomSafePadding }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
        ListEmptyComponent={sortedSongs == null ? null : emptyComponent}
        extraData={manage ? selected : `${showIndex ? 1 : 0}_${playMusicInfo?.id ?? ''}`}
      />
      <Menu
        ref={menuRef}
        menus={menus}
        onPress={handleMenuPress}
        presentation="sheet"
        musicInfo={menuSong ? toMusicInfo(menuSong) : null}
      />
      <MetadataEditModal ref={metadataEditRef} onUpdate={handleUpdateMetadata} />
      <FileInfoModal ref={fileInfoModalRef} />
      <Modal ref={batchModalRef} animationType="fade" transparent bgColor="rgba(0,0,0,0.5)">
        <View style={styles.batchModalWrap}>
          <View
            style={{
              ...styles.batchModalCard,

              backgroundColor: theme['c-music-bar'] || theme['c-page-base'],
              borderColor: theme['c-surface-border'],
            }}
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
