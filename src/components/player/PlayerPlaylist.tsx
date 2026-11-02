import {
  forwardRef,
  useImperativeHandle,
  useRef,
  useState,
  useEffect,
  useCallback,
  memo,
  useMemo,
} from 'react'
import AnimatedSlideUpPanel, {
  SLIDE_UP_OPEN_DURATION,
  type AnimatedSlideUpPanelType,
} from '@/components/common/AnimatedSlideUpPanel'
import { useI18n } from '@/lang'
import {
  Dimensions,
  FlatList,
  StyleSheet,
  View,
  TouchableOpacity,
  ImageBackground,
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
import listState from '@/store/list/state'
import { addTempPlayList } from '@/core/player/tempPlayList'
import { Icon } from '@/components/common/Icon.tsx'
import { useWindowSize } from '@/utils/hooks'
import PanelBlurBackground from '@/components/common/PanelBlurBackground'
import { useThemeGradientBg } from '@/utils/hooks/useThemeGradientBg'

import OnlineListItem from '@/components/OnlineList/ListItem'
import ListMenu, {
  type ListMenuType,
  type Position,
  type SelectInfo,
} from '@/components/OnlineList/ListMenu'
import { removeListMusics } from '@/core/list'
import {
  handleDislikeMusic,
  handleLikeMusic,
  handleTxLikeMusic,
  handleKgLikeMusic,
  handleShowAlbumDetail,
  handleShowArtistDetail,
  handleShowMusicSourceDetail,
} from '@/components/OnlineList/listAction'
import { handleShare } from '@/screens/Home/Views/Mylist/MusicList/listAction'
import settingState from '@/store/setting/state'
import commonState from '@/store/common/state'
import SimilarSongsModal, { type SimilarSongsModalType } from '@/components/SimilarSongsModal'
import { openMvFromMusicInfo } from '@/core/mv'
import { isOneDriveMusicInfo } from '@/core/oneDrive/utils'
import { defaultHeaders } from '../common/Image'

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
    pageScale > 1 ? Math.round(LIST_ITEM_HEIGHT * pageScale * appFontSize) : scaleSizeH(LIST_ITEM_HEIGHT)

  const playerInfo = usePlayInfo()
  const playerMusicInfo = usePlayerMusicInfo()
  const [playlist, setPlaylist] = useState<LX.Player.PlayMusic[]>([])
  const [isVisible, setIsVisible] = useState(false)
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

  const customBgPicPath = useSettingValue('theme.customBgPicPath')
  const isDynamicBg = useSettingValue('theme.dynamicBg')
  const dynamicBgGlobal = useSettingValue('theme.dynamicBgGlobal')
  const dynamicPic = useBgPic()
  const bgStyle = useSettingValue('playDetail.bgStyle')
  const useGradient =
    bgStyle === 'trueGaussianGradient' && isDynamicBg && dynamicBgGlobal && typeof dynamicPic === 'string'
  const pic = customBgPicPath || (dynamicBgGlobal ? dynamicPic : null)
  // 与 PageContent 同理：app 设置（theme.picOpacity / theme.blur）优先，主题 extInfo 兜底
  const settingPicOpacity = useSettingValue('theme.picOpacity')
  const settingBlur = useSettingValue('theme.blur')
  const picOpacity = typeof settingPicOpacity === 'number' ? settingPicOpacity : theme['bg-opacity']
  const blur = typeof settingBlur === 'number' ? settingBlur : theme['bg-blur']
  const forceRenderScript = useSettingValue('playDetail.forceRenderScript')

  const themePortraitBg = theme['bg-image']
  const themeLandscapeBg = theme['bg-image-landscape']
  const themeBg = isLandscape
    ? themeLandscapeBg || themePortraitBg
    : themePortraitBg || themeLandscapeBg
  const bgSource = !applyGlobalBackground
    ? undefined
    : (() => {
        if (pic) return { uri: pic, headers: defaultHeaders }
        if (typeof themeBg === 'string' && themeBg) return { uri: themeBg, headers: defaultHeaders }
        return themeBg
      })()
  const isUserBackground = applyGlobalBackground && (Boolean(pic) || theme.isCustom)
  const themeGradientPic = useThemeGradientBg()
  const hasBg = Boolean(bgSource) || useGradient || !!themeGradientPic

  useImperativeHandle(ref, () => ({
    show() {
      const current = playlistRef.current
      const idx = current.findIndex(
        (item) => ('progress' in item ? item.metadata.musicInfo.id : item.id) === playerMusicInfo.id
      )
      openIndexRef.current = idx > 0 ? idx : undefined
      clearScrollRetries()
      lastScrollOffsetRef.current = 0
      userScrolledRef.current = false
      setIsVisible(true)
    },
  }))
  const { activeIndex, totalCount } = useMemo(() => {
    if (!playlist.length) return { activeIndex: -1, totalCount: 0 }

    const index = playlist.findIndex(
      (item) => ('progress' in item ? item.metadata.musicInfo.id : item.id) === playerMusicInfo.id
    )
    return { activeIndex: index, totalCount: playlist.length }
  }, [playlist, playerMusicInfo.id])

  useEffect(() => {
    if (isVisible) {
      panelRef.current?.setVisible(true)
      if (playerInfo.playerListId) {
        const currentList = getListMusicSync(playerInfo.playerListId)
        setPlaylist(currentList)
      }
    }
  }, [isVisible, playerInfo.playerListId])
  useEffect(() => {
    const handleListUpdate = (ids: string[]) => {
      if (!isVisible || !playerInfo.playerListId || !ids.includes(playerInfo.playerListId)) return
      setPlaylist(getListMusicSync(playerInfo.playerListId))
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
      const idx = current.findIndex(
        (item) => ('progress' in item ? item.metadata.musicInfo.id : item.id) === playerMusicInfo.id
      )
      if (idx <= -1) return
      const firstVisibleCount = Math.max(1, Math.floor(panelHeight / rowH) - 1)
      if (idx < firstVisibleCount) {
        clearScrollRetries()
        return
      }
      const safeIndex = Math.min(idx, current.length - 1)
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
      } catch {
      }
    }
    clearScrollRetries()
    scrollRetryTimersRef.current = [SLIDE_UP_SETTLE_MS, SLIDE_UP_SETTLE_MS + 180, SLIDE_UP_SETTLE_MS + 500, SLIDE_UP_SETTLE_MS + 1100].map(
      (delay) => setTimeout(attempt, delay)
    )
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
    addTempPlayList([
      {
        listId: playerState.playMusicInfo.listId!,
        musicInfo: info.musicInfo,
        isTop: true,
      },
    ])
    toast('已添加到下一首播放')
  }

  const onDownload = (info: SelectInfo) => {
    musicDownloadModalRef.current?.show(info.musicInfo)
  }

  const onRemove = (info: SelectInfo) => {
    const listId = playerInfo.playerListId
    if (!listId) return
    removeListMusics(listId, [info.musicInfo.id])
      .then(() => {
        setPlaylist(getListMusicSync(listId))
        toast('已移除')
      })
      .catch((err) => {
        toast('移除失败: ' + err.message)
      })
  }

  const onArtistDetail = (info: SelectInfo) => {
    requestAnimationFrame(() => {
      handleShowArtistDetail(
        commonState.componentIds[commonState.componentIds.length - 1]?.id!,
        info.musicInfo
      )
      panelRef.current?.setVisible(false)
    })
  }

  const onAlbumDetail = (info: SelectInfo) => {
    requestAnimationFrame(() => {
      handleShowAlbumDetail(
        commonState.componentIds[commonState.componentIds.length - 1]?.id!,
        info.musicInfo
      )
      panelRef.current?.setVisible(false)
    })
  }

  const onSimilarSongs = (info: SelectInfo) => {
    panelRef.current?.setVisible(false)
    similarSongsModalRef.current?.show(info.musicInfo)
  }

  const onLike = (info: SelectInfo) => {
    if (info.musicInfo.source === 'wy') {
      handleLikeMusic(info.musicInfo as LX.Music.MusicInfoOnline)
    } else if (info.musicInfo.source === 'tx') {
      handleTxLikeMusic(info.musicInfo as LX.Music.MusicInfoOnline)
    } else if (info.musicInfo.source === 'kg') {
      handleKgLikeMusic(info.musicInfo as LX.Music.MusicInfoOnline)
    }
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

  const handlePanelHide = () => {
    setIsVisible(false)
  }

  return (
    <>
      {/*
        `inline`：页内渲染。Activity 是 edge-to-edge（导航条透明），这样面板能一直盖到
        屏幕最底的小白条区域；走 Modal 的话面板底边会停在导航条上方（用户红框那条）。
      */}
      <AnimatedSlideUpPanel ref={panelRef} onHide={handlePanelHide} height={panelHeight} inline>
        <View
          style={{
            ...styles.panelContent,
            /*
              ✅ 2026-11-02 最终对齐上游 `panels/base/panelBase.tsx`：
              面板底**只有一层** `colors.backdrop`（我们的 `c-backdrop`），
              没有不透明垫底、没有背景图、没有渐变。
              之前那层 `c-page-base` 在你主题里算出来是纯黑（页面底 #0000001F 压到底上），
              所以整块面板变成"纯黑不透明" —— 那是我们自造的，上游没有这一层。
            */
            backgroundColor: theme['c-backdrop'],
          }}
        >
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
            keyExtractor={(item, index) => ('progress' in item ? item.id : item.id + index)}
            initialScrollIndex={openIndexRef.current}
            initialNumToRender={10}
            getItemLayout={getItemLayout}
            scrollEventThrottle={50}
            onScroll={(e) => {
              lastScrollOffsetRef.current = e.nativeEvent.contentOffset.y
            }}
            onScrollBeginDrag={() => {
              userScrolledRef.current = true
              clearScrollRetries()
            }}
          />
        </View>
      </AnimatedSlideUpPanel>

      <ListMenu
        ref={listMenuRef}
        onPlay={() => {}}
        onPlayLater={onPlayLater}
        onAdd={onAdd}
        onDownload={onDownload}
        onCopyName={handleShare}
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
    // 与上游 `panelBase` 的 `rpx(28)` 对齐（≈14dp）
    borderTopLeftRadius: 14,
    borderTopRightRadius: 14,
    overflow: 'hidden',
    // 面板现在铺到屏幕最底（Modal 开了 navigationBarTranslucent），
    // 留一点底部内距，最后一行不会顶到系统导航条下面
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
})
