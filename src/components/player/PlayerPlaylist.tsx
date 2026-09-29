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
import { getPageScale, scaleSizeH } from '@/utils/pixelRatio'
import { LIST_ITEM_HEIGHT, LIST_IDS } from '@/config/constant'
import { useFontSize } from '@/store/common/hook'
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
import { useThemeGradientBg } from '@/utils/hooks/useThemeGradientBg'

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
  // 行高与 OnlineList/ListItem 内部高度同公式（设计高×k×应用字体倍率），
  // 保证 getItemLayout / 滚动定位与实际渲染一致。手机（≤869dp）k=1 用原曲线值。
  const appFontSize = useFontSize()
  const pageScale = getPageScale(windowWidth)
  const rowHeight =
    pageScale > 1 ? Math.round(LIST_ITEM_HEIGHT * pageScale * appFontSize) : scaleSizeH(LIST_ITEM_HEIGHT)

  const playerInfo = usePlayInfo()
  const playerMusicInfo = usePlayerMusicInfo()
  const [playlist, setPlaylist] = useState<LX.Player.PlayMusic[]>([])
  const [isVisible, setIsVisible] = useState(false)
  // 始终指向最新的 playlist，供延时 scrollToIndex 使用（避免闭包捕获旧列表长度）
  const playlistRef = useRef<LX.Player.PlayMusic[]>([])
  playlistRef.current = playlist
  const musicDownloadModalRef = useRef<MusicDownloadModalType>(null)
  // 本次面板打开时要定位的歌曲索引（undefined = 不需要，如列表空/当前歌在顶部）。
  // 只在 show() 时写入； FlatList 挂载消费一次，不随后续渲染变化（initialScrollIndex 仅挂载时生效）。
  const openIndexRef = useRef<number | undefined>(undefined)
  // ⚠️ Modal 内 FlatList 的 initialScrollIndex / scrollToIndex 在 Android 上偶发被原生侧
  // 静默丢弃（原生视图未就绪时滚动不落地，已知 Modal+Android 组合问题）⇒ 表现为「渲染窗口
  // 在中部、视口却停在顶部」整屏空白，且随机交替（输赢取决于 Modal 首帧时序）。
  // 对策：onScroll 持续记录真实 contentOffset，定位时「先校验、没到位就重试」，而不是单次盲滚。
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
  // 「主题模糊渐变」：同一条渐变链、图源换成当前主题背景图（与「动态背景应用到全局」互斥）
  const themeGradientPic = useThemeGradientBg()
  const hasBg = Boolean(bgSource) || useGradient || !!themeGradientPic

  useImperativeHandle(ref, () => ({
    show() {
      // 打开瞬间锁定要定位的歌曲索引（playlistRef / playerMusicInfo 此时都是最新值），
      // 供 FlatList 首次挂载的 initialScrollIndex 使用 —— 挂载即按该索引计算渲染窗口，
      // 从根上避开「挂载后 100ms 盲滚 scrollToIndex」与 Modal 首帧布局的竞态。
      // 竞态的偶发表征：头部计数正常、列表整屏空白且不再恢复（渲染窗口停在顶部，
      // 视口却被滚到中部，中间没有任何已渲染单元格）。
      const current = playlistRef.current
      const idx = current.findIndex(
        (item) => ('progress' in item ? item.metadata.musicInfo.id : item.id) === playerMusicInfo.id
      )
      openIndexRef.current = idx > 0 ? idx : undefined
      // 新一轮定位开始：清掉上一轮的重试定时器与状态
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
  // 打开/切歌时把当前歌定位到视口中部。单次 scrollToIndex 在 Modal 内偶发不落地
  // （见上方注释），所以采用「校验实际 offset + 分批重试」：每次尝试先对比 onScroll
  // 上报的真实 contentOffset 与目标偏移，已到位就停止；未到位就再滚一次，直到到位
  // 或重试用完。用户手动拖动后立即停手，不抢滚动位置。
  useEffect(() => {
    if (!isVisible || playlist.length === 0) {
      clearScrollRetries()
      return
    }
    const rowH = rowHeight
    const attempt = () => {
      // 用户已手动拖动过列表，不再自动定位
      if (userScrolledRef.current) return
      const current = playlistRef.current
      if (current.length === 0) return
      const idx = current.findIndex(
        (item) => ('progress' in item ? item.metadata.musicInfo.id : item.id) === playerMusicInfo.id
      )
      if (idx <= -1) return
      // 当前歌曲已在首次渲染范围内时不要强制居中，否则会把列表第一行顶出弹窗
      const firstVisibleCount = Math.max(1, Math.floor(panelHeight / rowH) - 1)
      if (idx < firstVisibleCount) {
        clearScrollRetries()
        return
      }
      const safeIndex = Math.min(idx, current.length - 1)
      // scrollToIndex(viewPosition:0.5 + viewOffset:行高一半) 的落点 = 行首偏移
      const expectedOffset = rowH * Math.floor(safeIndex / columnCount)
      // 已到位（initialScrollIndex 生效 / 上次滚动已落地）——停止重试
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
        // 极端情况下 getItemLayout 越界仍可能抛 Invariant，兜住不崩溃
      }
    }
    clearScrollRetries()
    // 首次立即尝试（列表已布局时直接到位），后续拉开间隔兜底 Modal 首帧未就绪的丢滚动
    scrollRetryTimersRef.current = [0, 180, 500, 1100].map((delay) =>
      setTimeout(attempt, delay)
    )
    return clearScrollRetries
  }, [isVisible, panelHeight, playlist, playerMusicInfo.id, columnCount, rowHeight])

  // 切歌后恢复自动定位资格（用户上一次的拖动不应阻止跟随新歌）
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
          console.error('[MV] 网易云: 获取MV失败:', err instanceof Error ? err.message : err)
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
          console.error('[MV] QQ: 获取MV失败:', err instanceof Error ? err.message : err)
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
          console.error('[MV] 酷狗: 获取MV失败:', err instanceof Error ? err.message : err)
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
          ) : hasBg && themeGradientPic ? (
            <View style={{ position: 'absolute', left: 0, top: 0, bottom: 0, right: 0 }}>
              <GradientBackground instanceId="player-playlist" pic={themeGradientPic} blur={blur} trueGaussian forceRenderScript={forceRenderScript} />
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
            initialScrollIndex={openIndexRef.current}
            initialNumToRender={10}
            getItemLayout={getItemLayout}
            scrollEventThrottle={50}
            onScroll={(e) => {
              lastScrollOffsetRef.current = e.nativeEvent.contentOffset.y
            }}
            onScrollBeginDrag={() => {
              // 用户开始手动拖动：停止自动定位重试，不抢滚动位置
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
