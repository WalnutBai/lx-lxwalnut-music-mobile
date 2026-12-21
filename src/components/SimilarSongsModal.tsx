import { forwardRef, useCallback, useImperativeHandle, useMemo, useRef, useState } from 'react'
import { Dimensions, FlatList, TouchableOpacity, View } from 'react-native'

import AnimatedSlideUpPanel, {
  type AnimatedSlideUpPanelType,
} from '@/components/common/AnimatedSlideUpPanel'
import PanelHandle from '@/components/common/PanelHandle'
import PanelSheetBackground from '@/components/common/PanelSheetBackground'
import Text from '@/components/common/Text'
import MusicAddModal, { type MusicAddModalType } from '@/components/MusicAddModal'
import MusicDownloadModal, {
  type MusicDownloadModalType,
} from '@/screens/Home/Views/Mylist/MusicList/MusicDownloadModal'
import OnlineListItem from '@/components/OnlineList/ListItem'
import ListMenu, {
  type ListMenuType,
  type Position,
  type SelectInfo,
} from '@/components/OnlineList/ListMenu'
import { useI18n } from '@/lang'
import { playOnlineList } from '@/core/list'
import { usePlayerMusicInfo } from '@/store/player/hook'
import { useTheme } from '@/store/theme/hook'
import { useSettingValue } from '@/store/setting/hook'
import { useFontSize } from '@/store/common/hook'
import { useWindowSize } from '@/utils/hooks'
import { getPageScale, scaleSizeH } from '@/utils/pixelRatio'
import { LIST_ITEM_HEIGHT } from '@/config/constant'
import { createStyle, toast, type RowInfo } from '@/utils/tools'
import { addPlayLater } from '@/core/player/playLater'
import playerState from '@/store/player/state'
import settingState from '@/store/setting/state'
import commonState from '@/store/common/state'
import {
  handleDislikeMusic,
  handleLikeMusic,
  handleShowAlbumDetail,
  handleShowArtistDetail,
  handleShowMusicSourceDetail,
  handleTxLikeMusic,
} from '@/components/OnlineList/listAction'
import { handleShare } from '@/screens/Home/Views/Mylist/MusicList/listAction'
import { openMvFromMusicInfo } from '@/core/mv'
import wyApi from '@/utils/musicSdk/wy'
import txApi from '@/utils/musicSdk/tx'

const LIST_ID = 'similar_songs_list'
const PAGE_SIZE = 30

export interface SimilarSongsModalType {
  show: (musicInfo: LX.Music.MusicInfo) => void
}

export default forwardRef<SimilarSongsModalType, {}>((props, ref) => {
  const panelRef = useRef<AnimatedSlideUpPanelType>(null)
  const flatListRef = useRef<FlatList>(null)
  const listMenuRef = useRef<ListMenuType>(null)
  const musicAddModalRef = useRef<MusicAddModalType>(null)
  const musicDownloadModalRef = useRef<MusicDownloadModalType>(null)
  const currentMusicInfoRef = useRef<LX.Music.MusicInfoOnline | null>(null)
  const currentListRef = useRef<LX.Music.MusicInfoOnline[]>([])
  const offsetRef = useRef(0)
  const hasMoreRef = useRef(true)
  const loadingRef = useRef(false)
  const requestIdRef = useRef(0)
  const [visible, setVisible] = useState(false)
  const [title, setTitle] = useState('相似歌曲')
  const [playlist, setPlaylist] = useState<LX.Music.MusicInfoOnline[]>([])
  const [status, setStatus] = useState<'idle' | 'loading' | 'end' | 'error'>('idle')
  const playerMusicInfo = usePlayerMusicInfo()
  const theme = useTheme()
  const t = useI18n()
  const { width: windowWidth, height: windowHeight } = useWindowSize()
  const panelHeight = Math.floor((windowHeight || Dimensions.get('window').height) * 0.72)
  const appFontSize = useFontSize()
  const pageScale = getPageScale(windowWidth)
  const rowHeight =
    pageScale > 1
      ? Math.round(LIST_ITEM_HEIGHT * pageScale * appFontSize)
      : scaleSizeH(LIST_ITEM_HEIGHT)
  const showCover = useSettingValue('list.isShowCover')
  const isLandscape = windowWidth > windowHeight
  const columnCount = isLandscape ? 2 : 1
  const rowInfo = useMemo<RowInfo>(
    () => ({ rowNum: columnCount, rowWidth: isLandscape ? '50%' : '100%' }),
    [columnCount, isLandscape]
  )

  const loadData = useCallback(async (isAppend = false) => {
    const musicInfo = currentMusicInfoRef.current
    if (!musicInfo || loadingRef.current) return
    if (isAppend && !hasMoreRef.current) return

    loadingRef.current = true
    const requestId = ++requestIdRef.current
    setStatus('loading')

    try {
      let detailList: LX.Music.MusicInfoOnline[] = []

      if (musicInfo.source === 'wy') {
        detailList = await wyApi.dailyRec.getSimilarSongs(
          musicInfo.meta.songId,
          PAGE_SIZE,
          isAppend ? offsetRef.current : 0
        )
      } else if (musicInfo.source === 'tx') {
        detailList = await txApi.dailyRec.getSimilarSongs(musicInfo.meta.id, PAGE_SIZE)
      }

      if (requestId !== requestIdRef.current) return

      const existsIds = new Set(
        (isAppend ? currentListRef.current : [musicInfo]).map((item) => item.id)
      )
      const nextList = detailList.filter((item) => {
        if (existsIds.has(item.id)) return false
        existsIds.add(item.id)
        return true
      })
      const list = isAppend ? [...currentListRef.current, ...nextList] : nextList

      currentListRef.current = list
      offsetRef.current = isAppend ? offsetRef.current + PAGE_SIZE : PAGE_SIZE
      hasMoreRef.current = (detailList?.length ?? 0) >= PAGE_SIZE && nextList.length > 0

      setPlaylist(list)
      setStatus(hasMoreRef.current ? 'idle' : 'end')

      if (!isAppend && !list.length) toast('没有找到相似歌曲')
    } catch (err: any) {
      if (requestId !== requestIdRef.current) return
      setStatus('error')
      toast(err?.message || '获取相似歌曲失败')
    } finally {
      if (requestId === requestIdRef.current) loadingRef.current = false
    }
  }, [])

  const openForMusicInfo = useCallback(
    (musicInfo: LX.Music.MusicInfo) => {
      if (musicInfo.source !== 'wy' && musicInfo.source !== 'tx') {
        toast('该源歌曲无法查看相似歌曲')
        return
      }

      currentMusicInfoRef.current = musicInfo as LX.Music.MusicInfoOnline
      currentListRef.current = []
      offsetRef.current = 0
      hasMoreRef.current = true
      loadingRef.current = false
      requestIdRef.current += 1
      setTitle(`相似歌曲 - ${musicInfo.name}`)
      setPlaylist([])
      setStatus('loading')

      const open = () => {
        panelRef.current?.setVisible(true)
        void loadData(false)
      }

      if (visible) {
        open()
      } else {
        setVisible(true)
        requestAnimationFrame(open)
      }
    },
    [loadData, visible]
  )

  useImperativeHandle(ref, () => ({
    show: openForMusicInfo,
  }))

  const handleLoadMore = useCallback(() => {
    void loadData(currentListRef.current.length > 0)
  }, [loadData])

  const handlePlay = useCallback((index: number) => {
    if (!currentListRef.current.length) return
    panelRef.current?.setVisible(false)
    void playOnlineList(LIST_ID, currentListRef.current, index)
  }, [])

  const handleHide = useCallback(() => {
    requestIdRef.current += 1
    loadingRef.current = false
    setVisible(false)
  }, [])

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

  const onAdd = (info: SelectInfo) => {
    musicAddModalRef.current?.show({
      musicInfo: info.musicInfo,
      isMove: false,
      listId: '',
    })
  }

  const onPlayLater = (info: SelectInfo) => {
    addPlayLater([info.musicInfo], playerState.playMusicInfo.listId ?? null)
  }

  const onDownload = (info: SelectInfo) => {
    musicDownloadModalRef.current?.show(info.musicInfo)
  }

  const onRemove = (info: SelectInfo) => {
    const targets = info.selectedList.length ? info.selectedList : [info.musicInfo]
    const ids = new Set(targets.map((item) => item.id))
    const next = currentListRef.current.filter((item) => !ids.has(item.id))
    currentListRef.current = next
    setPlaylist(next)
    toast('已移除')
  }

  const onMusicSourceDetail = (info: SelectInfo) => {
    panelRef.current?.setVisible(false)
    requestAnimationFrame(() => {
      void handleShowMusicSourceDetail(info.musicInfo)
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

  const onDislikeMusic = (info: SelectInfo) => {
    void handleDislikeMusic(info.musicInfo, LIST_ID)
  }

  const onLike = (info: SelectInfo) => {
    const { musicInfo } = info
    if (musicInfo.source === 'wy') {
      void handleLikeMusic(musicInfo)
    } else if (musicInfo.source === 'tx') {
      void handleTxLikeMusic(musicInfo)
    }
  }

  const renderItem = ({ item, index }: { item: LX.Music.MusicInfoOnline; index: number }) => {
    const renderableMusicInfo: LX.Music.MusicInfoOnline = {
      ...item,
      id: item.id,
      name: item.name,
      singer: item.singer,
      source: item.source as LX.OnlineSource,
      interval: item.interval,
      alias: item.alias || null,
      artists: item.artists || [],
      meta: {
        ...item.meta,
        songId: item.meta.songId,
        picUrl: item.meta.picUrl,
        albumName: item.meta.albumName,
        qualitys: item.meta.qualitys || [],
        _qualitys: item.meta._qualitys || {},
        fee: item.meta.fee ?? 0,
        originCoverType: item.meta.originCoverType ?? 0,
      },
    } as LX.Music.MusicInfoOnline

    return (
      <OnlineListItem
        item={renderableMusicInfo}
        index={index}
        onPress={() => handlePlay(index)}
        onLongPress={() => {}}
        onShowMenu={(musicInfo, index, position) => {
          handleShowMenu(item, index, position)
        }}
        playingId={playerMusicInfo.id}
        rowInfo={rowInfo}
        showCover={showCover}
      />
    )
  }

  const getItemLayout = useCallback(
    (_data: ArrayLike<LX.Music.MusicInfoOnline> | null | undefined, index: number) => {
      const rowIndex = Math.floor(index / columnCount)
      return {
        length: rowHeight,
        offset: rowHeight * rowIndex,
        index,
      }
    },
    [columnCount, rowHeight]
  )

  const footerCanLoadMore =
    status === 'error' || (status === 'idle' && playlist.length > 0 && hasMoreRef.current)
  const footerLabel =
    status === 'loading'
      ? t('list_loading')
      : status === 'error'
        ? t('list_error')
        : status === 'end' && playlist.length > 0
          ? t('list_end')
          : status === 'idle' && playlist.length > 0 && hasMoreRef.current
            ? t('recommend_stream_load_more')
            : null

  return visible ? (
    <>
      <AnimatedSlideUpPanel ref={panelRef} onHide={handleHide} height={panelHeight} inline>
        <View
          style={{
            ...styles.panelContent,
            backgroundColor: theme['c-root-background'],
          }}
        >
          <PanelSheetBackground />
          <PanelHandle onDragClose={() => panelRef.current?.setVisible(false)} />
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              gap: Math.round(8 * pageScale),
              paddingHorizontal: Math.round(16 * pageScale),
              paddingTop: Math.round(6 * pageScale),
              paddingBottom: Math.round(10 * pageScale),
            }}
          >
            <Text size={15} color={theme['c-font']} numberOfLines={1} style={{ fontWeight: '600' }}>
              {title}
            </Text>
            {playlist.length > 0 ? (
              <Text size={10} color={theme['c-font-label']} numberOfLines={1}>
                {`${playlist.length}`}
              </Text>
            ) : null}
          </View>
          <FlatList
            key={`similar-songs-${columnCount}`}
            ref={flatListRef}
            style={styles.list}
            data={playlist}
            numColumns={columnCount}
            columnWrapperStyle={columnCount > 1 ? styles.row : undefined}
            renderItem={renderItem}
            keyExtractor={(item, index) =>
              `${item.source}_${item.id}_${item.meta?.songId ?? ''}_${index}`
            }
            initialNumToRender={12}
            removeClippedSubviews={false}
            windowSize={11}
            maxToRenderPerBatch={12}
            getItemLayout={getItemLayout}
            scrollEventThrottle={50}
            onEndReachedThreshold={0.5}
            onEndReached={handleLoadMore}
            ListFooterComponent={
              footerLabel ? (
                <TouchableOpacity
                  activeOpacity={0.7}
                  onPress={footerCanLoadMore ? handleLoadMore : undefined}
                  style={styles.loadMore}
                >
                  <Text size={13} color={theme['c-font-label']}>
                    {footerLabel}
                  </Text>
                </TouchableOpacity>
              ) : null
            }
          />
        </View>
      </AnimatedSlideUpPanel>

      <ListMenu
        ref={listMenuRef}
        onPlay={(info) => handlePlay(info.index)}
        onPlayLater={onPlayLater}
        onAdd={onAdd}
        onDownload={onDownload}
        onCopyName={(info) => handleShare(info.musicInfo)}
        onLike={onLike}
        onArtistDetail={onArtistDetail}
        onAlbumDetail={onAlbumDetail}
        onSimilarSongs={(info) => openForMusicInfo(info.musicInfo)}
        onDislikeMusic={onDislikeMusic}
        onMusicSourceDetail={onMusicSourceDetail}
        onPlayMv={onPlayMv}
        onRemove={onRemove}
      />
      <MusicAddModal ref={musicAddModalRef} />
      {settingState.setting['download.enable'] && (
        <MusicDownloadModal ref={musicDownloadModalRef} onDownloadInfo={() => {}} />
      )}
    </>
  ) : null
})

const styles = createStyle({
  panelContent: {
    flex: 1,
    borderTopLeftRadius: 14,
    borderTopRightRadius: 14,
    overflow: 'hidden',
    paddingBottom: 16,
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
