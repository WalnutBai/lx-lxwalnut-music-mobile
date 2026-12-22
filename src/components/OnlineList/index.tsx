import { getQQLikedSongKey, resolveQQTrack } from '@/utils/musicSdk/tx/qqTrackIdentity'
import { commitPlatformTracksWrite, isOwnFavoriteList } from '@/core/platformPlaylists'
import { capturePlaylistAccount, isCurrentPlaylistAccount } from '@/core/platformPlaylistSession'
import { useRef, useState, forwardRef, useImperativeHandle, useCallback, useEffect } from 'react'
import { BackHandler, View } from 'react-native'
import List, { type ListProps, type ListType, type Status, type RowInfoType } from './List'
import ListMenu, { type ListMenuType, type Position, type SelectInfo } from './ListMenu'
import ListMusicMultiAdd, {
  type MusicMultiAddModalType as ListAddMultiType,
} from '@/components/MusicMultiAddModal'
import ListMusicAdd, {
  type MusicAddModalType as ListMusicAddType,
} from '@/components/MusicAddModal'
import BatchDownloadModal, { type BatchDownloadModalType } from './BatchDownloadModal'
import useSelection from '@/components/Selection/useSelection'
import SelectionBar from '@/components/Selection/SelectionBar'
import {
  handleDislikeMusic,
  handlePlay,
  handlePlayLater,
  handleShare,
  handleShowMusicSourceDetail,
  handleShowArtistDetail,
  handleShowAlbumDetail,
  handleLikeMusic,
  handleTxLikeMusic,
  handleKgLikeMusic,
} from './listAction'
import { handleClearMusicCache } from '@/screens/Home/Views/Mylist/MusicList/listAction'
import { removeListMusics } from '@/core/list'
import { LIST_IDS } from '@/config/constant'
import MusicDownloadModal, {
  type MusicDownloadModalType,
} from '@/screens/Home/Views/Mylist/MusicList/MusicDownloadModal'
import { confirmDialog, createStyle, toast } from '@/utils/tools'
import wyApi from '@/utils/musicSdk/wy/user'
import txUserApi from '@/utils/musicSdk/tx/user'
import {
  removeSongsFromPlaylist as removeKgSongsFromPlaylist,
  getPlaylistSongs as getKgPlaylistSongs,
} from '@/utils/musicSdk/kg/utils/api'
import { openMvFromMusicInfo } from '@/core/mv'
import { useI18n } from '@/lang'
import { updateWySubscribedPlaylistTrackCount } from '@/store/user/action.ts'
import { publishPlaylistTrackChanges } from '@/core/playlistTrackChanges'
import commonState from '@/store/common/state'
import songlistState from '@/store/songlist/state'
import listState from '@/store/list/state'
import { useSettingValue } from '@/store/setting/hook.ts'
import SimilarSongsModal, { type SimilarSongsModalType } from '@/components/SimilarSongsModal'
import { SelectionUiContext, type SelectionUi } from '@/components/Selection/SelectionContext'

export interface OnlineListProps {
  onRefresh: ListProps['onRefresh']
  onLoadMore: ListProps['onLoadMore']
  onPlayList?: ListProps['onPlayList']
  progressViewOffset?: ListProps['progressViewOffset']
  ListHeaderComponent?: ListProps['ListHeaderComponent']
  ListFooterComponent?: ListProps['ListFooterComponent']
  onScroll?: ListProps['onScroll']
  checkHomePagerIdle?: boolean
  rowType?: RowInfoType
  listId?: string
  /**
   * The "playlist identity" this list belongs to, used for long-press locating only
   * (single-song play goes to the preview list).
   * `listId` is sometimes a UI sentinel (`search` / `album`) and cannot serve as the identity.
   */
  locateListId?: string
  playingId?: string | null
  /** Pressing a row joins the whole list into the play list instead of playing one song. */
  playListOnPress?: boolean
  onListUpdate?: ListProps['onListUpdate']
  onFavoriteRemoved?: (item: LX.Music.MusicInfoOnline) => void
  favoriteRowsSource?: ListProps['favoriteRowsSource']
  isCreator?: boolean
  onChangePosition?: (info: SelectInfo) => void
  onToggleSource?: (info: SelectInfo) => void
  componentId?: string
  useLocalData?: boolean
  variant?: ListProps['variant']
  showIndex?: boolean
  cardStyle?: ListProps['cardStyle']
  selectionActionsInHeader?: boolean
  /**
   * 2026-11-05: the **full song fetcher** that "select all" needs. It used to select only the
   * pages already loaded (a 45-song list could select just 30). When this is passed, the full
   * list is pulled first (shared `ensureFullList`) and then everything is selected.
   */
  onEnsureAll?: () => Promise<LX.Music.MusicInfoOnline[] | null | undefined>
  onRemoveMusic?: (ids: string[]) => void | Promise<void>
}

export interface OnlineListType {
  setList: (list: LX.Music.MusicInfoOnline[], isAppend?: boolean, showSource?: boolean) => void
  setStatus: (val: Status) => void
  deferAutoLoadMore: () => void
  getList: () => LX.Music.MusicInfoOnline[]
  scrollToInfo: (info: LX.Music.MusicInfoOnline) => void
  scrollToTop: (animated?: boolean) => void
  exitMultiSelectMode: () => void
  enterMultiSelectMode: () => void
  batchDownload: () => void
  addAllToSheet: (list?: LX.Music.MusicInfoOnline[]) => void
}

export default forwardRef<OnlineListType, OnlineListProps>(
  (
    {
      onRefresh,
      onLoadMore,
      onPlayList,
      progressViewOffset,
      ListHeaderComponent,
      ListFooterComponent,
      onScroll,
      checkHomePagerIdle = false,
      rowType,
      listId,
      locateListId,
      playingId,
      playListOnPress,
      onListUpdate,
      onFavoriteRemoved,
      favoriteRowsSource,
      isCreator = false,
      componentId: componentId_raw,
      useLocalData = false,
      variant,
      showIndex,
      cardStyle,
      selectionActionsInHeader = false,
      onEnsureAll,
      onRemoveMusic,
      onChangePosition,
      onToggleSource,
    },
    ref
  ) => {
    const listRef = useRef<ListType>(null)
    const listMusicAddRef = useRef<ListMusicAddType>(null)
    const listMusicMultiAddRef = useRef<ListAddMultiType>(null)
    const listMenuRef = useRef<ListMenuType>(null)
    const musicDownloadModalRef = useRef<MusicDownloadModalType>(null)
    const batchDownloadModalRef = useRef<BatchDownloadModalType>(null)
    const similarSongsModalRef = useRef<SimilarSongsModalType>(null)
    const selection = useSelection<string>()
    const { selectedSet, finish: finishSelection, prune: pruneSelection } = selection
    const [total, setTotal] = useState(0)
    const t = useI18n()
    const kgCookie = useSettingValue('common.kg_cookie')

    const getOrderedIds = useCallback(
      () => (listRef.current?.getList() ?? []).map((item) => item.id),
      []
    )
    /**
     * Select all: with `onEnsureAll` pull the full list first, otherwise fall back to
     * "select what is loaded".
     */
    const handleToggleAll = useCallback(() => {
      if (!onEnsureAll) {
        selection.toggleSelectAll(getOrderedIds())
        return
      }
      void onEnsureAll()
        .then((all) => {
          const ids = (all ?? listRef.current?.getList() ?? []).map((item) => item.id)
          selection.toggleSelectAll(ids)
        })
        .catch(() => {
          selection.toggleSelectAll(getOrderedIds())
        })
    }, [onEnsureAll, selection, getOrderedIds])

    const getSelectedList = useCallback(() => {
      return (listRef.current?.getList() ?? []).filter((item) => selectedSet.has(item.id))
    }, [selectedSet])
    const hancelExitSelect = useCallback(() => {
      finishSelection()
    }, [finishSelection])

    const handleListUpdate = useCallback(
      (list: LX.Music.MusicInfoOnline[]) => {
        setTotal((prev) => (prev === list.length ? prev : list.length))
        pruneSelection(list.map((item) => item.id))
        onListUpdate?.(list)
      },
      [onListUpdate, pruneSelection]
    )

    const heartListId = useLocalData ? undefined : listId
    const heartListRef = useRef(heartListId)
    const favoriteRemovedRef = useRef(onFavoriteRemoved)
    heartListRef.current = heartListId
    favoriteRemovedRef.current = onFavoriteRemoved
    const handleHeart = useCallback((item: LX.Music.MusicInfoOnline) => {
      const target = heartListRef.current
      const write =
        item.source === 'wy'
          ? handleLikeMusic(item, target)
          : item.source === 'tx'
            ? handleTxLikeMusic(item, target)
            : item.source === 'kg'
              ? handleKgLikeMusic(item, target)
              : undefined
      void write?.then((removedFromFavorites) => {
        if (removedFromFavorites && target === heartListRef.current)
          favoriteRemovedRef.current?.(item)
      })
    }, [])

    useImperativeHandle(ref, () => ({
      setList(list, isAppend = false, showSource = false) {
        listRef.current?.setList(list, isAppend, showSource)
      },
      setStatus(val) {
        listRef.current?.setStatus(val)
      },
      deferAutoLoadMore() {
        listRef.current?.deferAutoLoadMore()
      },
      getList() {
        return listRef.current?.getList() ?? []
      },
      scrollToInfo(info) {
        listRef.current?.scrollToInfo(info)
      },
      scrollToTop(animated = false) {
        listRef.current?.scrollToTop(animated)
      },
      exitMultiSelectMode() {
        hancelExitSelect()
      },
      enterMultiSelectMode() {
        selection.enter()
      },
      batchDownload() {
        handleBatchDownload()
      },
      addAllToSheet(target) {
        const list = target?.length ? target : (listRef.current?.getList() ?? [])
        if (!list.length) return
        listMusicMultiAddRef.current?.show({ selectedList: list, listId: '', isMove: false })
      },
    }))

    const handleBatchDownload = useCallback(() => {
      const selectedList = getSelectedList()
      if (!selectedList.length) return
      batchDownloadModalRef.current?.show(selectedList)
    }, [getSelectedList])

    useEffect(() => {
      if (!selection.selectionMode) return
      const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
        finishSelection()
        return true
      })
      return () => subscription.remove()
    }, [selection.selectionMode, finishSelection])

    const showMenu = (musicInfo: LX.Music.MusicInfoOnline, index: number, position: Position) => {
      listMenuRef.current?.show(
        {
          musicInfo,
          index,
          single: false,
          selectedList: getSelectedList(),
        },
        position
      )
    }

    const handleAddMusic = (info: SelectInfo) => {
      if (info.selectedList.length) {
        listMusicMultiAddRef.current?.show({
          selectedList: info.selectedList,
          listId: '',
          isMove: false,
        })
      } else {
        listMusicAddRef.current?.show({ musicInfo: info.musicInfo, listId: '', isMove: false })
      }
    }

    const canMove = useLocalData && !!listId && listState.allList.some(({ id }) => id === listId)
    const openMoveModal = (
      musicInfo: LX.Music.MusicInfoOnline,
      selectedList: LX.Music.MusicInfoOnline[]
    ) => {
      if (!useLocalData || !listId || !listState.allList.some(({ id }) => id === listId)) return
      if (selectedList.length) {
        listMusicMultiAddRef.current?.show({ selectedList, listId, isMove: true })
      } else {
        listMusicAddRef.current?.show({ musicInfo, listId, isMove: true })
      }
    }

    const handleShowArtist = (info: SelectInfo) => {
      const componentId =
        componentId_raw ?? commonState.componentIds[commonState.componentIds.length - 1]?.id!
      void handleShowArtistDetail(componentId, info.musicInfo)
    }

    const handleShowAlbum = (info: SelectInfo) => {
      const componentId =
        componentId_raw ?? commonState.componentIds[commonState.componentIds.length - 1]?.id!
      handleShowAlbumDetail(componentId, info.musicInfo)
    }
    const handlePlayMv = useCallback((info: SelectInfo) => {
      void openMvFromMusicInfo(info.musicInfo)
    }, [])
    const handleRemoveMusic = useCallback(
      (info: SelectInfo) => {
        const musicInfos = info.selectedList.length ? info.selectedList : [info.musicInfo]

        if (onRemoveMusic) {
          const ids = musicInfos.map((m) => m.id)
          void Promise.resolve(onRemoveMusic(ids))
            .then(() => {
              toast(t('list_edit_action_tip_remove_success'))
              hancelExitSelect()
            })
            .catch((err) => {
              toast('移除失败: ' + (err?.message ?? err))
            })
          return
        }
        if (!listId) return

        if (useLocalData) {
          const localListId = songlistState.listDetailInfo.id
          if (!localListId) {
            toast('不支持的操作')
            return
          }
          const ids = musicInfos.map((m) => m.id)
          removeListMusics(localListId, ids)
            .then(() => {
              toast(t('list_edit_action_tip_remove_success'))
              hancelExitSelect()
            })
            .catch((err) => {
              toast('移除失败: ' + err.message)
            })
          return
        }

        if (listId.startsWith('wy__')) {
          const account = capturePlaylistAccount('wy')
          const playlistId = listId.replace('wy__', '')
          const songIds = musicInfos.map((m) => m.meta.songId)
          wyApi
            .manipulatePlaylistTracks('del', playlistId, songIds, account)
            .then(() => {
              const likes = isOwnFavoriteList(account, listId)
              if (
                !commitPlatformTracksWrite(
                  account,
                  likes,
                  () => {
                    updateWySubscribedPlaylistTrackCount(playlistId, -songIds.length)
                  },
                  { likes: { ids: songIds, liked: false } }
                )
              )
                return
              toast(t('list_edit_action_tip_remove_success'))

              publishPlaylistTrackChanges({
                source: 'wy',
                listId: playlistId,
                likes,
                removed: musicInfos,
              })
              hancelExitSelect()
            })
            .catch((err) => {
              if (isCurrentPlaylistAccount(account)) toast('移除失败: ' + err.message)
            })
        } else if (listId.startsWith('tx__')) {
          const account = capturePlaylistAccount('tx')
          const playlistId = listId.replace('tx__', '')
          const songMids = musicInfos.map((item) => {
            const track = resolveQQTrack(item)
            return track.songId || track.songMid
          })
          txUserApi
            .removeSongFromPlaylist(playlistId, songMids)
            .then((result) => {
              const likes = result.isLikedPlaylist
              if (
                !commitPlatformTracksWrite(account, likes, undefined, {
                  likes: { ids: result.confirmedIds, liked: false },
                })
              )
                return
              if (result.failedCount) {
                toast(`已移除 ${result.removedCount} 首，另有 ${result.failedCount} 首未确认移除`)
              } else {
                toast(t('list_edit_action_tip_remove_success'))
              }

              const confirmed = new Set<string>(result.confirmedIds)
              publishPlaylistTrackChanges({
                source: 'tx',
                listId: playlistId,
                likes,
                removed: musicInfos.filter((music) => confirmed.has(getQQLikedSongKey(music))),
              })
              hancelExitSelect()
            })
            .catch((err) => {
              if (isCurrentPlaylistAccount(account)) toast('移除失败: ' + err.message)
            })
        } else if (listId.startsWith('kg__')) {
          const account = capturePlaylistAccount('kg')
          if (!kgCookie) {
            toast('请先登录酷狗音乐')
            return
          }
          const playlistId = listId.replace('kg__', '')
          const numericListId = (() => {
            const parts = playlistId.split('_')
            return parts.length >= 4 ? Number(parts[3]) : Number(playlistId)
          })()
          if (!numericListId || isNaN(numericListId)) {
            toast('无法获取歌单ID')
            return
          }
          getKgPlaylistSongs(kgCookie, playlistId, 1, 500)
            .then((songsResult) => {
              if (!isCurrentPlaylistAccount(account)) return
              if (!songsResult.success || !songsResult.data?.list) {
                toast('获取歌单歌曲失败')
                return
              }
              const hashToFileId = new Map<string, number>()
              for (const song of songsResult.data.list) {
                if (song.songmid && song.fileId)
                  hashToFileId.set(song.songmid.toLowerCase(), song.fileId)
              }
              const selected = musicInfos.flatMap((m) => {
                const meta = m.meta as LX.Music.MusicInfoMeta_kg & { songmid?: string }
                const hash = String(meta.songmid || meta.songId || m.id || '').toLowerCase()
                const fileId = hashToFileId.get(hash)
                return fileId ? [{ fileId, likeId: meta.hash || meta.songId, music: m }] : []
              })
              if (!selected.length) {
                toast('找不到对应的歌曲')
                return
              }
              return removeKgSongsFromPlaylist(
                kgCookie,
                numericListId,
                selected.map(({ fileId }) => fileId)
              ).then((result) => ({ result, selected, ids: selected.map(({ likeId }) => likeId) }))
            })
            .then((reply) => {
              if (!reply || !isCurrentPlaylistAccount(account)) return
              const { result, ids, selected } = reply
              if (result.success) {
                const likes = isOwnFavoriteList(account, listId)
                if (
                  !commitPlatformTracksWrite(account, likes, undefined, {
                    likes: { ids, liked: false },
                  })
                )
                  return
                toast(
                  ids.length === musicInfos.length
                    ? t('list_edit_action_tip_remove_success')
                    : `已移除 ${ids.length} 首，另有 ${musicInfos.length - ids.length} 首未确认移除`
                )

                publishPlaylistTrackChanges({
                  source: 'kg',
                  listId: playlistId,
                  likes,
                  removed: selected.map(({ music }) => music),
                })
                hancelExitSelect()
              } else {
                toast('移除失败: ' + result.message)
              }
            })
            .catch((err) => {
              if (isCurrentPlaylistAccount(account)) toast('移除失败: ' + err.message)
            })
        } else if (listId === LIST_IDS.TEMP) {
          const ids = musicInfos.map((m) => m.id)
          removeListMusics(LIST_IDS.TEMP, ids)
            .then(() => {
              toast(t('list_edit_action_tip_remove_success'))
              hancelExitSelect()
            })
            .catch((err) => {
              toast('移除失败: ' + err.message)
            })
        } else {
          toast('不支持的操作')
        }
      },
      [listId, hancelExitSelect, t, kgCookie, useLocalData, onRemoveMusic]
    )

    const selectedListForActions = getSelectedList()
    const hasSelection = selectedListForActions.length > 0
    const removableList =
      listId === LIST_IDS.TEMP ||
      listId.startsWith('wy__') ||
      listId.startsWith('tx__') ||
      listId.startsWith('kg__')
    const canRemove = !!listId && (useLocalData || (isCreator && removableList))
    const selectionActions = [
      {
        key: 'playLater',
        label: t('selection_play_next'),
        hidden: !hasSelection,
        onPress: () => {
          handlePlayLater(
            selectedListForActions[0],
            selectedListForActions,
            hancelExitSelect,
            listId ?? null
          )
        },
      },
      {
        key: 'add',
        label: t('selection_add_to_sheet'),
        hidden: !hasSelection,
        onPress: () => {
          listMusicMultiAddRef.current?.show({
            selectedList: selectedListForActions,
            listId: '',
            isMove: false,
          })
        },
      },
      {
        key: 'move',
        label: t('move_to'),
        hidden: !hasSelection || !canMove,
        onPress: () => {
          if (hasSelection) openMoveModal(selectedListForActions[0], selectedListForActions)
        },
      },
      {
        key: 'download',
        label: t('download'),
        hidden: !hasSelection,
        onPress: handleBatchDownload,
      },
      {
        key: 'remove',
        label: t('list_remove'),
        hidden: !hasSelection || !canRemove,
        onPress: () => {
          void confirmDialog({
            message: t('list_remove_music_multi_tip', { num: selectedListForActions.length }),
            confirmButtonText: t('list_remove_tip_button'),
          }).then((isRemove) => {
            if (!isRemove) return
            handleRemoveMusic({
              musicInfo: selectedListForActions[0],
              selectedList: selectedListForActions,
              index: 0,
              single: false,
            })
          })
        },
      },
    ]

    const selectionUi: SelectionUi = {
      active: selection.selectionMode,
      count: selection.selectedIds.length,
      total,
      allSelected: selection.isAllSelected(getOrderedIds()),
      rangeEnabled: selection.isRangeAvailable(getOrderedIds()),
      actionsInHeader: selectionActionsInHeader,
      actions: selectionActions,
      onRange: () => selection.applyRange(getOrderedIds()),
      onInvert: () => selection.invert(getOrderedIds()),
      onToggleAll: handleToggleAll,
      onExit: hancelExitSelect,
    }
    const floatingActions = selectionActionsInHeader
      ? undefined
      : [
          ...selectionActions,
          { key: 'exit', label: t('selection_exit'), onPress: hancelExitSelect },
        ]

    return (
      <SelectionUiContext.Provider value={selectionUi}>
        <View style={styles.container}>
          <View style={{ flex: 1 }}>
            <List
              ref={listRef}
              listId={listId}
              onLike={handleHeart}
              favoriteRowsSource={favoriteRowsSource}
              locateListId={locateListId}
              onShowMenu={showMenu}
              selectionMode={selection.selectionMode}
              selectedIds={selection.selectedSet}
              onToggleSelection={(item) => selection.toggle(item.id)}
              onEnterSelection={(item) => selection.enter([item.id])}
              onRefresh={onRefresh}
              onLoadMore={onLoadMore}
              onPlayList={onPlayList}
              progressViewOffset={progressViewOffset}
              ListHeaderComponent={ListHeaderComponent}
              ListFooterComponent={ListFooterComponent}
              onScroll={onScroll}
              checkHomePagerIdle={checkHomePagerIdle}
              rowType={rowType}
              playingId={playingId}
              playListOnPress={playListOnPress}
              onListUpdate={handleListUpdate}
              variant={variant}
              showIndex={showIndex}
              cardStyle={cardStyle}
            />
            <SelectionBar
              visible={selection.selectionMode}
              allSelected={selection.isAllSelected(getOrderedIds())}
              rangeEnabled={selection.isRangeAvailable(getOrderedIds())}
              onRange={() => selection.applyRange(getOrderedIds())}
              onInvert={() => selection.invert(getOrderedIds())}
              onToggleAll={handleToggleAll}
              floatingActions={floatingActions}
            />
            <MusicDownloadModal ref={musicDownloadModalRef} onDownloadInfo={(info) => {}} />
            <BatchDownloadModal ref={batchDownloadModalRef} onConfirm={hancelExitSelect} />
          </View>
          <ListMusicAdd ref={listMusicAddRef} onAdded={hancelExitSelect} />
          <ListMusicMultiAdd ref={listMusicMultiAddRef} onAdded={hancelExitSelect} />
          <ListMenu
            ref={listMenuRef}
            listId={listId}
            isCreator={isCreator}
            onPlay={(info) => {
              handlePlay(info.musicInfo, locateListId ?? null)
            }}
            onPlayLater={(info) => {
              hancelExitSelect()
              handlePlayLater(info.musicInfo, info.selectedList, hancelExitSelect, listId)
            }}
            onCopyName={(info) => {
              handleShare(info.musicInfo)
            }}
            onAdd={handleAddMusic}
            onMove={
              canMove ? (info) => openMoveModal(info.musicInfo, info.selectedList) : undefined
            }
            onRemove={handleRemoveMusic}
            onArtistDetail={handleShowArtist}
            onAlbumDetail={handleShowAlbum}
            onSimilarSongs={(info) => {
              similarSongsModalRef.current?.show(info.musicInfo)
            }}
            onMusicSourceDetail={(info) => {
              void handleShowMusicSourceDetail(info.musicInfo)
            }}
            onDislikeMusic={(info) => {
              void handleDislikeMusic(info.musicInfo, listId)
            }}
            onDownload={(info) => musicDownloadModalRef.current?.show(info.musicInfo)}
            onLike={(info) => handleHeart(info.musicInfo)}
            onPlayMv={handlePlayMv}
            onClearCache={(info) => {
              void handleClearMusicCache(info.musicInfo)
            }}
            onChangePosition={onChangePosition}
            onToggleSource={onToggleSource}
          />
          <SimilarSongsModal ref={similarSongsModalRef} />
          {}
        </View>
      </SelectionUiContext.Provider>
    )
  }
)

const styles = createStyle({
  container: {
    flex: 1,
    overflow: 'hidden',
  },
  list: {
    flex: 1,
  },
  exitMultipleModeBtn: {
    height: 40,
  },
})
