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
  type AnimatedSlideUpPanelType,
} from '@/components/common/AnimatedSlideUpPanel'
import { useI18n } from '@/lang'
import { Dimensions, FlatList, View, TouchableOpacity, ImageBackground } from 'react-native'
import Text from '@/components/common/Text'
import { useSidebarFollowCustomTheme, useTheme } from '@/store/theme/hook'
import playerState from '@/store/player/state'
import { getListMusicSync } from '@/utils/listManage'
import { usePlayInfo, usePlayerMusicInfo } from '@/store/player/hook'
import { playList } from '@/core/player/player'
import { createStyle, toast, type RowInfo } from '@/utils/tools'
import { scaleSizeH } from '@/utils/pixelRatio'
import { LIST_ITEM_HEIGHT, LIST_IDS } from '@/config/constant'
import MusicAddModal, { type MusicAddModalType } from '@/components/MusicAddModal'
import MusicDownloadModal, {
  type MusicDownloadModalType,
} from '@/screens/Home/Views/Mylist/MusicList/MusicDownloadModal'
import { useSettingValue } from '@/store/setting/hook'
import listState from '@/store/list/state'
import { addTempPlayList } from '@/core/player/tempPlayList'
import { Icon } from '@/components/common/Icon.tsx'
import { useWindowSize } from '@/utils/hooks'
import GradientBackground from '@/screens/PlayDetail/components/GradientBackground'

import OnlineListItem from '@/components/OnlineList/ListItem'
import ListMenu, {
  type ListMenuType,
  type Position,
  type SelectInfo,
} from '@/components/OnlineList/ListMenu'
import { removeListMusics } from '@/core/list'
import * as playlistService from '@/core/xiaomusic/xiaomiPlaylistService'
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
import { getMvUrl as getWyMvUrl } from '@/utils/musicSdk/wy/mv.js'
import { getMvUrl as getTxMvUrl } from '@/utils/musicSdk/tx/mv.js'
import { getMvUrl as getKgMvUrl } from '@/utils/musicSdk/kg/mv.js'
import { isOneDriveMusicInfo } from '@/core/oneDrive/utils'
import { useBgPic } from '@/store/common/hook'
import { defaultHeaders } from '../common/Image'

export interface PlayerPlaylistType {
  show: () => void
}

export default forwardRef<PlayerPlaylistType, { customTitle?: string }>((props, ref) => {
  const { customTitle } = props
  const panelRef = useRef<AnimatedSlideUpPanelType>(null)
  const flatListRef = useRef<FlatList>(null)
  const t = useI18n()
  const theme = useTheme()
  const applyGlobalBackground = useSidebarFollowCustomTheme()
  const { width: windowWidth, height: windowHeight } = useWindowSize()
  const panelHeight = Math.floor((windowHeight || Dimensions.get('window').height) * 0.72)

  const playerInfo = usePlayInfo()
  const playerMusicInfo = usePlayerMusicInfo()
  const [playlist, setPlaylist] = useState<LX.Player.PlayMusic[]>([])
  const [isVisible, setIsVisible] = useState(false)
  const scrollTimerRef = useRef<ReturnType<typeof setTimeout>>()
  // 始终指向最新的 playlist，供延时 scrollToIndex 使用（避免闭包捕获旧列表长度）
  const playlistRef = useRef<LX.Player.PlayMusic[]>([])
  playlistRef.current = playlist
  const musicDownloadModalRef = useRef<MusicDownloadModalType>(null)
  const listMenuRef = useRef<ListMenuType>(null)
  const musicAddModalRef = useRef<MusicAddModalType>(null)
  const similarSongsModalRef = useRef<SimilarSongsModalType>(null)
  const isShowAlbumName = useSettingValue('list.isShowAlbumName')
  const showCover = useSettingValue('list.isShowCover')
  const isLandscape = windowWidth > windowHeight
  const columnCount = isLandscape ? 2 : 1
  const rowInfo = useMemo<RowInfo>(
    () => ({ rowNum: columnCount, rowWidth: isLandscape ? '50%' : '100%' }),
    [columnCount, isLandscape]
  )

  // 背景图与导航栏使用同一开关：仅自定义主题且开关开启时显示。
  const dynamicPic = useBgPic()
  const dynamicBgGlobal = useSettingValue('theme.dynamicBgGlobal')
  const customBgPicPath = useSettingValue('theme.customBgPicPath')
  const pic = customBgPicPath || (dynamicBgGlobal ? dynamicPic : null)
  const picOpacity = useSettingValue('theme.picOpacity')
  const blur = useSettingValue('theme.blur')
  const bgStyle = useSettingValue('playDetail.bgStyle')
  const forceRenderScript = useSettingValue('playDetail.forceRenderScript')

  // 模糊渐变模式：当背景风格为 trueGaussianGradient 且有动态封面时启用
  const useGradient = bgStyle === 'trueGaussianGradient' && dynamicBgGlobal && typeof dynamicPic === 'string'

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
  const hasBg = Boolean(bgSource) || useGradient

  useImperativeHandle(ref, () => ({
    show() {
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
    if (isVisible && playlist.length > 0) {
      clearTimeout(scrollTimerRef.current)
      scrollTimerRef.current = setTimeout(() => {
        const current = playlistRef.current
        if (current.length === 0) return
        const idx = current.findIndex(
          (item) =>
            ('progress' in item ? item.metadata.musicInfo.id : item.id) === playerMusicInfo.id
        )
        if (idx <= -1) return
        // 当前歌曲已在首次渲染范围内时不要强制居中，否则会把列表第一行顶出弹窗。
        const firstVisibleCount = Math.max(
          1,
          Math.floor(panelHeight / scaleSizeH(LIST_ITEM_HEIGHT)) - 1
        )
        if (idx < firstVisibleCount) return
        const safeIndex = Math.min(idx, current.length - 1)
        try {
          flatListRef.current?.scrollToIndex({
            index: safeIndex,
            viewPosition: 0.5,
            viewOffset: scaleSizeH(LIST_ITEM_HEIGHT) / 2,
            animated: false,
          })
        } catch {
          // 极端情况下 getItemLayout 越界仍可能抛 Invariant，兜住不崩溃
        }
      }, 100)
      return () => clearTimeout(scrollTimerRef.current)
    }
  }, [isVisible, panelHeight, playlist, playerMusicInfo.id])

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
        isShowAlbumName={isShowAlbumName}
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
        length: scaleSizeH(LIST_ITEM_HEIGHT),
        offset: scaleSizeH(LIST_ITEM_HEIGHT) * rowIndex,
        index,
      }
    },
    [columnCount]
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

  const onPushToXiaomi = useCallback(
    (info: SelectInfo) => {
      if (!playerInfo.playerListId) {
        toast('无法获取歌单信息')
        return
      }
      const songs = getListMusicSync(playerInfo.playerListId)
      if (!songs || songs.length === 0) {
        toast('歌单为空')
        return
      }
      console.log(
        `[推送小爱] 歌曲数: ${songs.length}, 点击索引: ${info.index}, 列表ID: ${playerInfo.playerListId}, 歌曲列表:`,
        songs.map((s) => s.name)
      )
      playlistService.pushPlaylist(songs, '', info.index)
      toast(global.i18n.t('xiaomusic_pushed_playlist', { n: songs.length }))
    },
    [playerInfo.playerListId]
  )

  const onPlayMv = (info: SelectInfo) => {
    const musicInfo = info.musicInfo as LX.Music.MusicInfoOnline
    console.log('[MV] 点击播放MV, source:', musicInfo.source, 'musicInfo:', musicInfo)

    if (musicInfo.source === 'wy') {
      const mvId = musicInfo.meta.mv
      if (!mvId) {
        console.log('[MV] 网易云: 无MV ID')
        return
      }

      console.log('[MV] 网易云: 获取MV URL, mvId:', mvId)
      panelRef.current?.setVisible(false)
      getWyMvUrl(mvId)
        .then((data) => {
          console.log('[MV] 网易云: 获取MV URL成功:', data)
          global.app_event.showVideoPlayer(data.url)
        })
        .catch((err) => {
          console.error('[MV] 网易云: 获取MV失败:', err)
          toast(err.message || '获取MV失败')
        })
    } else if (musicInfo.source === 'tx') {
      const vid = musicInfo.meta.vid
      if (!vid) {
        console.log('[MV] QQ: 无VID')
        return
      }

      console.log('[MV] QQ: 获取MV URL, vid:', vid)
      panelRef.current?.setVisible(false)
      getTxMvUrl(vid)
        .then((data) => {
          console.log('[MV] QQ: 获取MV URL成功:', data)
          global.app_event.showVideoPlayer(data.url)
        })
        .catch((err) => {
          console.error('[MV] QQ: 获取MV失败:', err)
          toast(err.message || '获取MV失败')
        })
    } else if (musicInfo.source === 'kg') {
      const mixSongId = musicInfo.meta.mixSongId || musicInfo.mixSongId
      const songName = musicInfo.name
      const singerName = musicInfo.singer
      if (!mixSongId) {
        console.log('[MV] 酷狗: 无mixSongId')
        toast('无法获取歌曲ID')
        return
      }

      console.log(
        '[MV] 酷狗: 开始获取MV, mixSongId:',
        mixSongId,
        'songName:',
        songName,
        'singerName:',
        singerName
      )
      panelRef.current?.setVisible(false)
      getKgMvUrl(String(mixSongId), songName, singerName)
        .then((data) => {
          console.log('[MV] 酷狗: 获取MV URL成功:', data)
          if (data && data.url) {
            global.app_event.showVideoPlayer(data.url)
          } else {
            console.log('[MV] 酷狗: 返回数据无URL:', data)
            toast('获取MV链接失败')
          }
        })
        .catch((err) => {
          console.error('[MV] 酷狗: 获取MV失败:', err)
          toast(err.message || '该歌曲暂无MV')
        })
    }
  }

  const handlePanelHide = () => {
    setIsVisible(false)
  }

  return (
    <>
      <AnimatedSlideUpPanel ref={panelRef} onHide={handlePanelHide} height={panelHeight}>
        <View
          style={{
            ...styles.panelContent,
            backgroundColor: hasBg ? 'transparent' : theme['c-content-background'],
          }}
        >
          {hasBg && useGradient && typeof dynamicPic === 'string' ? (
            <View style={{ position: 'absolute', left: 0, top: 0, bottom: 0, right: 0 }}>
              <GradientBackground instanceId="player-playlist" pic={dynamicPic} blur={blur} trueGaussian forceRenderScript={forceRenderScript} />
            </View>
          ) : hasBg && bgSource ? (
            <ImageBackground
              style={{ position: 'absolute', left: 0, top: 0, bottom: 0, right: 0 }}
              source={bgSource}
              resizeMode="cover"
              blurRadius={blur}
            >
              <View
                style={{
                  flex: 1,
                  backgroundColor: isUserBackground
                    ? theme['c-content-background']
                    : theme['c-main-background'],
                  opacity: isUserBackground ? picOpacity / 100 : 1,
                }}
              />
            </ImageBackground>
          ) : null}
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
            initialNumToRender={10}
            getItemLayout={getItemLayout}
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
        onPushToXiaomi={onPushToXiaomi}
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
    borderTopLeftRadius: 8,
    borderTopRightRadius: 8,
    overflow: 'hidden',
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
