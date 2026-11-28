import {
  forwardRef,
  useImperativeHandle,
  useRef,
  useState,
  useEffect,
  useCallback,
  useMemo,
} from 'react'
import AnimatedSlideUpPanel, {
  SLIDE_UP_OPEN_DURATION,
  type AnimatedSlideUpPanelType,
} from '@/components/common/AnimatedSlideUpPanel'
import { useI18n } from '@/lang'
import PanelSheetBackground from '@/components/common/PanelSheetBackground'
import {
  Dimensions,
  FlatList,
  ImageBackground,
  StyleSheet,
  View,
  TouchableOpacity,
} from 'react-native'
import Text from '@/components/common/Text'
import { useSidebarFollowCustomTheme, useSurface, useTheme } from '@/store/theme/hook'
import playerState from '@/store/player/state'
import { getListMusicSync } from '@/utils/listManage'
import { usePlayInfo, usePlayerMusicInfo } from '@/store/player/hook'
import { playList } from '@/core/player/player'
import { createStyle, toast, type RowInfo } from '@/utils/tools'
import { getPageScale, scaleSizeH } from '@/utils/pixelRatio'
import { LIST_ITEM_HEIGHT, LIST_IDS } from '@/config/constant'
import { useFontSize, useBgPic } from '@/store/common/hook'
import MusicAddModal, { type MusicAddModalType } from '@/components/MusicAddModal'
import MusicDownloadModal, {
  type MusicDownloadModalType,
} from '@/screens/Home/Views/Mylist/MusicList/MusicDownloadModal'
import { useSettingValue } from '@/store/setting/hook'
import { defaultHeaders } from '@/components/common/Image'
import listState from '@/store/list/state'
import { addPlayLater } from '@/core/player/playLater'
import { Icon } from '@/components/common/Icon.tsx'
import { useWindowSize } from '@/utils/hooks'

import OnlineListItem from '@/components/OnlineList/ListItem'
import ListMenu, {
  type ListMenuType,
  type Position,
  type SelectInfo,
} from '@/components/OnlineList/ListMenu'
import { removeListMusics } from '@/core/list'
import {
  hasRecommendStream,
  isRecommendStreamExhausted,
  loadMoreRecommendStream,
} from '@/core/recommendStream'
import {
  handleDislikeMusic,
  handleKgLikeMusic,
  handleLikeMusic,
  handleShowAlbumDetail,
  handleShowArtistDetail,
  handleShowMusicSourceDetail,
  handleTxLikeMusic,
} from '@/components/OnlineList/listAction'
import commonState from '@/store/common/state'
import { handleShare } from '@/screens/Home/Views/Mylist/MusicList/listAction'
import settingState from '@/store/setting/state'

import SimilarSongsModal, { type SimilarSongsModalType } from '@/components/SimilarSongsModal'
import { openMvFromMusicInfo } from '@/core/mv'
import { isOneDriveMusicInfo } from '@/core/oneDrive/utils'

export interface PlayerPlaylistType {
  show: () => void
}

const SLIDE_UP_SETTLE_MS = SLIDE_UP_OPEN_DURATION + 100

export default forwardRef<PlayerPlaylistType, { customTitle?: string }>((props, ref) => {
  const { customTitle } = props
  const panelRef = useRef<AnimatedSlideUpPanelType>(null)
  const flatListRef = useRef<FlatList>(null)
  const t = useI18n()
  const theme = useTheme()
  const surface = useSurface()
  const applyGlobalBackground = useSidebarFollowCustomTheme()
  const { width: windowWidth, height: windowHeight } = useWindowSize()
  const panelHeight = Math.floor((windowHeight || Dimensions.get('window').height) * 0.72)
  const appFontSize = useFontSize()
  const pageScale = getPageScale(windowWidth)
  const rowHeight =
    pageScale > 1
      ? Math.round(LIST_ITEM_HEIGHT * pageScale * appFontSize)
      : scaleSizeH(LIST_ITEM_HEIGHT)

  const playerInfo = usePlayInfo()
  const playerMusicInfo = usePlayerMusicInfo()
  const [playlist, setPlaylist] = useState<LX.Player.PlayMusic[]>([])
  const [isVisible, setIsVisible] = useState(false)
  const [loadingMore, setLoadingMore] = useState(false)
  const playlistRef = useRef<LX.Player.PlayMusic[]>([])
  playlistRef.current = playlist
  const musicDownloadModalRef = useRef<MusicDownloadModalType>(null)
  const openIndexRef = useRef<number | undefined>(undefined)
  const lastScrollOffsetRef = useRef(0)
  const userScrolledRef = useRef(false)
  const scrollRetryTimersRef = useRef<ReturnType<typeof setTimeout>[]>([])
  const clearScrollRetries = () => {
    scrollRetryTimersRef.current.forEach(clearTimeout)
    scrollRetryTimersRef.current = []
  }
  const listMenuRef = useRef<ListMenuType>(null)
  const musicAddModalRef = useRef<MusicAddModalType>(null)
  const similarSongsModalRef = useRef<SimilarSongsModalType>(null)
  const showCover = useSettingValue('list.isShowCover')
  const isLandscape = windowWidth > windowHeight
  const columnCount = isLandscape ? 2 : 1
  const rowInfo = useMemo<RowInfo>(
    () => ({ rowNum: columnCount, rowWidth: isLandscape ? '50%' : '100%' }),
    [columnCount, isLandscape]
  )

  useImperativeHandle(ref, () => ({
    show() {
      const current = playlistRef.current
      const index = current.findIndex(
        (item) => ('progress' in item ? item.metadata.musicInfo.id : item.id) === playerMusicInfo.id
      )
      openIndexRef.current = index > 0 ? index : undefined
      clearScrollRetries()
      lastScrollOffsetRef.current = 0
      userScrolledRef.current = false
      setIsVisible(true)
    },
  }))
  const activeIndex = useMemo(
    () =>
      playlist.findIndex(
        (item) => ('progress' in item ? item.metadata.musicInfo.id : item.id) === playerMusicInfo.id
      ),
    [playlist, playerMusicInfo.id]
  )
  const totalCount = playlist.length

  useEffect(() => {
    if (isVisible) {
      panelRef.current?.setVisible(true)
      if (playerInfo.playerListId) {
        setPlaylist([...getListMusicSync(playerInfo.playerListId)])
      }
    }
  }, [isVisible, playerInfo.playerListId])
  useEffect(() => {
    const handleListUpdate = (ids: string[]) => {
      if (!isVisible || !playerInfo.playerListId || !ids.includes(playerInfo.playerListId)) return
      setPlaylist([...getListMusicSync(playerInfo.playerListId)])
    }
    global.app_event.on('myListMusicUpdate', handleListUpdate)
    return () => global.app_event.off('myListMusicUpdate', handleListUpdate)
  }, [isVisible, playerInfo.playerListId])
  useEffect(() => {
    if (!isVisible || playlist.length === 0) {
      clearScrollRetries()
      return
    }
    const rowH = rowHeight
    const attempt = () => {
      if (userScrolledRef.current) return
      const current = playlistRef.current
      if (current.length === 0) return
      const index = current.findIndex(
        (item) => ('progress' in item ? item.metadata.musicInfo.id : item.id) === playerMusicInfo.id
      )
      if (index <= -1) return
      const firstVisibleCount = Math.max(1, Math.floor(panelHeight / rowH) - 1)
      if (index < firstVisibleCount) {
        clearScrollRetries()
        return
      }
      const safeIndex = Math.min(index, current.length - 1)
      const expectedOffset = rowH * Math.floor(safeIndex / columnCount)
      if (Math.abs(lastScrollOffsetRef.current - expectedOffset) < rowH) {
        clearScrollRetries()
        return
      }
      try {
        flatListRef.current?.scrollToIndex({
          index: safeIndex,
          viewPosition: 0.5,
          viewOffset: rowH / 2,
          animated: false,
        })
      } catch {}
    }
    clearScrollRetries()
    scrollRetryTimersRef.current = [
      SLIDE_UP_SETTLE_MS,
      SLIDE_UP_SETTLE_MS + 180,
      SLIDE_UP_SETTLE_MS + 500,
      SLIDE_UP_SETTLE_MS + 1100,
    ].map((delay) => setTimeout(attempt, delay))
    return clearScrollRetries
  }, [isVisible, panelHeight, playlist, playerMusicInfo.id, columnCount, rowHeight])

  useEffect(() => {
    userScrolledRef.current = false
  }, [playerMusicInfo.id])

  const handlePlay = useCallback(
    (index: number) => {
      if (!playerInfo.playerListId) return
      panelRef.current?.setVisible(false)
      void playList(playerInfo.playerListId, index)
    },
    [playerInfo.playerListId]
  )

  const handleLoadMore = useCallback(async () => {
    if (loadingMore) return
    userScrolledRef.current = true
    setLoadingMore(true)
    try {
      const added = await loadMoreRecommendStream()
      if (!added) toast(t('recommend_stream_no_more'))
    } catch (error: any) {
      toast(t('load_failed_colon', { message: error?.message ?? error }))
    } finally {
      setLoadingMore(false)
    }
  }, [loadingMore, t])

  const handleShowMenu = useCallback(
    (musicInfo: LX.Music.MusicInfo, index: number, position: Position) => {
      const adaptedMusicInfo = {
        ...musicInfo,
        source: musicInfo.source as LX.OnlineSource,
        meta: {
          ...musicInfo.meta,
          qualitys: (musicInfo as LX.Music.MusicInfoOnline).meta.qualitys || [],
          _qualitys: (musicInfo as LX.Music.MusicInfoOnline).meta._qualitys || {},
        },
      } as LX.Music.MusicInfoOnline

      listMenuRef.current?.show(
        {
          musicInfo: adaptedMusicInfo,
          index,
          single: true,
          selectedList: [],
        },
        position
      )
    },
    []
  )

  const renderItem = ({ item, index }: { item: LX.Player.PlayMusic; index: number }) => {
    const originalMusicInfo = 'progress' in item ? item.metadata.musicInfo : item
    const isOneDrive = isOneDriveMusicInfo(originalMusicInfo)

    const renderableMusicInfo: LX.Music.MusicInfoOnline = {
      ...originalMusicInfo,
      id: originalMusicInfo.id,
      name: originalMusicInfo.name,
      singer: originalMusicInfo.singer,
      source: originalMusicInfo.source as LX.OnlineSource,
      interval: originalMusicInfo.interval,
      alias: originalMusicInfo.alias || null,
      artists: originalMusicInfo.artists || [],
      meta: {
        ...originalMusicInfo.meta,
        songId: originalMusicInfo.meta.songId,
        picUrl: originalMusicInfo.meta.picUrl,
        albumName: originalMusicInfo.meta.albumName,
        qualitys: (originalMusicInfo as LX.Music.MusicInfoOnline).meta.qualitys || [],
        _qualitys: (originalMusicInfo as LX.Music.MusicInfoOnline).meta._qualitys || {},
        fee: (originalMusicInfo as LX.Music.MusicInfoOnline).meta.fee ?? 0,
        originCoverType: (originalMusicInfo as LX.Music.MusicInfoOnline).meta.originCoverType ?? 0,
      },
    } as LX.Music.MusicInfoOnline

    const listIdForIcon =
      playerInfo.playerListId === LIST_IDS.TEMP
        ? listState.tempListMeta.id
        : playerInfo.playerListId

    return (
      <OnlineListItem
        item={renderableMusicInfo}
        index={index}
        onPress={() => handlePlay(index)}
        onLongPress={() => {}}
        onShowMenu={(musicInfo, index, position) => {
          handleShowMenu(originalMusicInfo, index, position)
        }}
        selectedList={[]}
        playingId={playerMusicInfo.id}
        rowInfo={rowInfo}
        listId={listIdForIcon ?? undefined}
        showCover={showCover}
        hideMenu={isOneDrive}
      />
    )
  }

  const getItemLayout = useCallback(
    (_data: ArrayLike<LX.Player.PlayMusic> | null | undefined, index: number) => {
      const rowIndex = Math.floor(index / columnCount)
      return {
        length: rowHeight,
        offset: rowHeight * rowIndex,
        index,
      }
    },
    [columnCount, rowHeight]
  )

  const onAdd = (info: SelectInfo) => {
    musicAddModalRef.current?.show({
      musicInfo: info.musicInfo,
      isMove: false,
      listId: playerState.playMusicInfo.listId!,
    })
  }

  const onPlayLater = (info: SelectInfo) => {
    addPlayLater([info.musicInfo], playerState.playMusicInfo.listId ?? null)
  }

  const onDownload = (info: SelectInfo) => {
    musicDownloadModalRef.current?.show(info.musicInfo)
  }

  const onRemove = (info: SelectInfo) => {
    const listId = playerInfo.playerListId
    if (!listId) return
    removeListMusics(listId, [info.musicInfo.id])
      .then(() => {
        setPlaylist([...getListMusicSync(listId)])
        toast('已移除')
      })
      .catch((err) => {
        toast('移除失败: ' + err.message)
      })
  }

  const onMusicSourceDetail = (info: SelectInfo) => {
    panelRef.current?.setVisible(false)
    requestAnimationFrame(() => {
      handleShowMusicSourceDetail(info.musicInfo)
    })
  }

  const onPlayMv = (info: SelectInfo) => {
    panelRef.current?.setVisible(false)
    void openMvFromMusicInfo(info.musicInfo)
  }

  const getComponentId = () =>
    commonState.componentIds[commonState.componentIds.length - 1]?.id ?? ''

  const onArtistDetail = (info: SelectInfo) => {
    panelRef.current?.setVisible(false)
    requestAnimationFrame(() => {
      void handleShowArtistDetail(getComponentId(), info.musicInfo)
    })
  }

  const onAlbumDetail = (info: SelectInfo) => {
    panelRef.current?.setVisible(false)
    requestAnimationFrame(() => {
      handleShowAlbumDetail(getComponentId(), info.musicInfo)
    })
  }

  const onSimilarSongs = (info: SelectInfo) => {
    panelRef.current?.setVisible(false)
    requestAnimationFrame(() => {
      similarSongsModalRef.current?.show(info.musicInfo)
    })
  }

  const onDislikeMusic = (info: SelectInfo) => {
    void handleDislikeMusic(info.musicInfo, playerInfo.playerListId ?? undefined)
  }

  const onLike = (info: SelectInfo) => {
    const { musicInfo } = info
    if (musicInfo.source === 'wy') {
      void handleLikeMusic(musicInfo)
    } else if (musicInfo.source === 'tx') {
      void handleTxLikeMusic(musicInfo)
    } else if (musicInfo.source === 'kg') {
      void handleKgLikeMusic(musicInfo)
    }
  }

  const handlePanelHide = () => {
    setIsVisible(false)
  }

  return (
    <>
      {}
      <AnimatedSlideUpPanel
        ref={panelRef}
        onHide={handlePanelHide}
        height={panelHeight}
        inline
        showBackdrop={false}
      >
        <View
          style={{
            ...styles.panelContent,
            backgroundColor: theme['c-root-background'],
          }}
        >
          {}
          <PanelSheetBackground />
          <View style={{ ...styles.header, borderBottomColor: theme['c-border-background'] }}>
            <View style={styles.headerTitleContainer}>
              <Text style={styles.panelTitle}>{customTitle || t('list_name_temp')}</Text>
              {activeIndex > -1 && (
                <Text style={styles.countText} size={12} color={theme['c-font-label']}>
                  {activeIndex + 1} / {totalCount}
                </Text>
              )}
            </View>
            <TouchableOpacity
              onPress={() => panelRef.current?.setVisible(false)}
              style={styles.closeButton}
            >
              <Icon name="close" size={14} color={theme['c-font-label']} />
            </TouchableOpacity>
          </View>
          <FlatList
            key={`player-playlist-${columnCount}`}
            ref={flatListRef}
            style={styles.list}
            data={playlist}
            numColumns={columnCount}
            columnWrapperStyle={columnCount > 1 ? styles.row : undefined}
            renderItem={renderItem}
            /*
              2026-11-05, first report: "playing the last track again left the top two rows unrendered".
              The key used to be `item.id + index`. When `id` is numeric that `+` is arithmetic
              addition, so different (id, index) pairs collide into one key (id=100,index=1 and
              id=99,index=2 both produce 101). React treats collided keys as the same row, so rows
              get dropped or mismatched. The list also contains a `progress` row (the now-playing
              marker) which moves with playback and therefore shifts the index of every row after
              it, so each track change or append remounted a large part of the list.
              The key is now position-independent (id + source + meta.songId): appending or
              inserting rows no longer affects existing ones.
            */
            /*
              2026-11-05, second report: "rows of the play queue occasionally do not render".
              The version above dropped `index` (`source_id_songId`). That is stable, but when the
              same song is queued twice (recommend-stream refill, manual duplicate add) the keys are
              identical, React treats them as one row and one of them is swallowed.
              `index` must therefore stay for uniqueness, and it must be concatenated as a string:
              `item.id + index` with a numeric id is addition, which is exactly what caused the
              earlier "top two rows not rendered" bug. Do not reintroduce it.
            */
            keyExtractor={(item, index) =>
              'progress' in item
                ? `progress_${index}`
                : `${item.source}_${item.id}_${(item as any).meta?.songId ?? ''}_${index}`
            }
            initialScrollIndex={openIndexRef.current}
            initialNumToRender={12}
            /*
              2026-11-05: on Android, `getItemLayout` + `initialScrollIndex` + the default clipping
              window leaves a few rows blank for a moment when opening or scrolling, until they are
              painted later. Disabling the clipping window and enlarging the retention window is the
              standard RN workaround.
            */
            removeClippedSubviews={false}
            windowSize={11}
            maxToRenderPerBatch={12}
            getItemLayout={getItemLayout}
            scrollEventThrottle={50}
            onScroll={(e) => {
              lastScrollOffsetRef.current = e.nativeEvent.contentOffset.y
            }}
            onScrollBeginDrag={() => {
              userScrolledRef.current = true
              clearScrollRetries()
            }}
            ListFooterComponent={
              hasRecommendStream() ? (
                <TouchableOpacity
                  activeOpacity={0.7}
                  onPress={() => void handleLoadMore()}
                  style={styles.loadMore}
                >
                  <Text size={13} color={theme['c-font-label']}>
                    {loadingMore
                      ? t('loading')
                      : isRecommendStreamExhausted()
                        ? t('recommend_stream_no_more')
                        : t('recommend_stream_load_more')}
                  </Text>
                </TouchableOpacity>
              ) : null
            }
          />
        </View>
      </AnimatedSlideUpPanel>

      <ListMenu
        ref={listMenuRef}
        onPlay={() => {}}
        onPlayLater={onPlayLater}
        onAdd={onAdd}
        onDownload={onDownload}
        onCopyName={(info) => handleShare(info.musicInfo)}
        onLike={onLike}
        onArtistDetail={onArtistDetail}
        onAlbumDetail={onAlbumDetail}
        onSimilarSongs={onSimilarSongs}
        onDislikeMusic={onDislikeMusic}
        onMusicSourceDetail={onMusicSourceDetail}
        onPlayMv={onPlayMv}
        onRemove={onRemove}
        isTempList={playerInfo.playerListId === LIST_IDS.TEMP}
      />
      <MusicAddModal ref={musicAddModalRef} />
      {settingState.setting['download.enable'] && (
        <MusicDownloadModal ref={musicDownloadModalRef} onDownloadInfo={() => {}} />
      )}
      <SimilarSongsModal ref={similarSongsModalRef} />
    </>
  )
})

const styles = createStyle({
  panelContent: {
    flex: 1,

    borderTopLeftRadius: 14,
    borderTopRightRadius: 14,
    overflow: 'hidden',

    paddingBottom: 16,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  headerTitleContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingLeft: 15,
  },
  panelTitle: {
    paddingVertical: 15,
    // paddingLeft: 15,
    fontSize: 14,
  },
  countText: {
    marginLeft: 8,
    paddingBottom: 1,
  },
  closeButton: {
    padding: 15,
  },
  list: {
    flex: 1,
  },
  row: {
    justifyContent: 'space-between',
  },
  loadMore: {
    paddingVertical: 14,
    alignItems: 'center',
  },
})
