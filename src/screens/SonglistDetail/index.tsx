import { useEffect, useLayoutEffect, useRef, useState, useMemo, useCallback } from 'react'
import { View, BackHandler, PanResponder, TouchableOpacity, StyleSheet } from 'react-native'
import MusicList, { type MusicListType, type PlaylistLoader } from './MusicList'
import type { ListInfoItem } from '@/store/songlist/state'
import { ListInfoContext } from './state'
import ActionBar from './ActionBar'
import ListHeaderBottomArea from '@/components/ListHeaderBottomArea'

import PlaylistInfoCard from '@/components/PlaylistInfoCard'
import { NAV_SHEAR_NATIVE_IDS } from '@/config/constant'
import { createStyle, toast } from '@/utils/tools'
import { useTheme } from '@/store/theme/hook'
import { useWindowSize } from '@/utils/hooks'
import { useStatusbarHeight } from '@/store/common/hook'
import { useI18n } from '@/lang'
import useDetailPageBaseColor from '@/utils/hooks/useDetailPageBaseColor'
import HeroWashBackground from './components/HeroWashBackground'

import { setPlaylistTitle, requestFullscreenDetail, releaseFullscreenDetail } from '@/core/common'
import commonState from '@/store/common/state'
import { Icon } from '@/components/common/Icon'
import { useIsWyPlaylistSubscribed, useWySubscribedPlaylists, useWyUid } from '@/store/user/hook'
import wyApi from '@/utils/musicSdk/wy/user'
import { addWySubscribedPlaylist, removeWySubscribedPlaylist } from '@/store/user/action'
import { COMPONENT_IDS } from '@/config/constant'
import { type DetailInfo } from './state'
import playerState from '@/store/player/state'
import { LIST_IDS, SOURCE_BRAND_COLORS } from '@/config/constant'
import listState from '@/store/list/state'
import { usePlayerMusicInfo } from '@/store/player/hook.ts'
import FloatingMultiSelectBar from '@/components/FloatingMultiSelectBar'
import MusicInfoOnline = LX.Music.MusicInfoOnline

const SOURCE_TAG_SOURCES: string[] = Object.keys(SOURCE_BRAND_COLORS)

const ListHeader = ({
  detailInfo,
  info,
  onBack,
  showSearchBar,
  searchText,
  isFuzzySearch,
  onToggleSearch,
  onSearchTextChanged,
  onToggleSearchMode,
  onBatchOperate,
  onAddToSheet,
  useLocalData,
}: {
  detailInfo: DetailInfo
  info: ListInfoItem
  onBack: () => void
  showSearchBar: boolean
  searchText: string
  isFuzzySearch: boolean
  onToggleSearch: () => void
  onSearchTextChanged: (text: string) => void
  onToggleSearchMode: () => void
  onBatchOperate: () => void
  onAddToSheet: () => void
  useLocalData: boolean
}) => {
  const theme = useTheme()
  const t = useI18n()
  const { width: winWidth, height: winHeight } = useWindowSize()
  const statusBarHeight = useStatusbarHeight()
  const loggedInUserId = useWyUid()
  const isSubscribed = useIsWyPlaylistSubscribed(info.id)
  const isLandscape = winWidth > winHeight
  const showBackButton = Boolean(onBack)

  const platformName = SOURCE_TAG_SOURCES.includes(info.source)
    ? t(`source_real_${info.source}`)
    : ''

  const isWyCreator = useMemo(() => {
    return (
      info.source === 'wy' &&
      detailInfo.userId &&
      String(detailInfo.userId) === String(loggedInUserId)
    )
  }, [info.source, detailInfo.userId, loggedInUserId])

  const showSubscribeButton = useMemo(() => {
    return info.source === 'wy' && !isWyCreator
  }, [info.source, isWyCreator])

  const toggleSubscribe = useCallback(() => {
    const newSubState = !isSubscribed
    wyApi
      .subPlaylist(String(info.id), newSubState)
      .then(() => {
        toast(newSubState ? '收藏成功' : '取消收藏成功')
        if (newSubState) {
          addWySubscribedPlaylist({
            id: info.id,
            userId: detailInfo.userId as number,
            name: detailInfo.name,
            coverImgUrl: detailInfo.imgUrl || '',
            trackCount: info.total || 0,
          })
        } else {
          removeWySubscribedPlaylist(info.id)
        }
      })
      .catch((err) => {
        toast(`操作失败: ${err.message}`)
      })
  }, [isSubscribed, info, detailInfo])

  return (
    <View style={styles.container}>
      <View
        style={[
          styles.content,
          {
            paddingTop: statusBarHeight + (showBackButton ? 40 : isLandscape ? 8 : 16),
          },
        ]}
        pointerEvents="box-none"
      >
        <PlaylistInfoCard
          name={detailInfo.name}
          cover={detailInfo.imgUrl}
          isFavorites={info.isFavorites}
          platformName={platformName || undefined}
          platformColor={SOURCE_BRAND_COLORS[info.source]}
          author={detailInfo.author}
          authorAvatar={detailInfo.authorAvatar}
          playCount={detailInfo.playCount}
          desc={detailInfo.desc}
          isLandscape={isLandscape}
          nativeIDS={{
            pic: `${NAV_SHEAR_NATIVE_IDS.songlistDetail_pic}_to_${info.id}`,
            title: NAV_SHEAR_NATIVE_IDS.songlistDetail_title,
          }}
        />

        <ListHeaderBottomArea
          isLandscape={isLandscape}
          showSearchBar={showSearchBar}
          searchText={searchText}
          onSearchTextChanged={onSearchTextChanged}
          isFuzzySearch={isFuzzySearch}
          onToggleSearchMode={onToggleSearchMode}
          panel={
            <ActionBar
              variant="panel"
              onBack={onBack}
              hideBack={Boolean(onBack)}
              songCount={Number(detailInfo.total) || 0}
              hideCollect={(info.source as string) === 'local'}
              onAddToSheet={onAddToSheet}
              onBatchOperate={onBatchOperate}
              onSearchPress={onToggleSearch}
              useLocalData={useLocalData}
              onSubscribePress={showSubscribeButton ? toggleSubscribe : undefined}
              isSubscribed={isSubscribed}
            />
          }
        />
      </View>
    </View>
  )
}

export default ({
  info,
  onBack,
  initialScrollToInfo,
  showPlaylistTitle = false,
  playlistTitleFallback = null,
  useLocalData = false,
  localMusics,
  loader,
  fullscreen = true,
}: {
  info: ListInfoItem
  onBack?: () => void
  initialScrollToInfo: MusicInfoOnline | null
  showPlaylistTitle?: boolean
  playlistTitleFallback?: string | null
  useLocalData?: boolean
  localMusics?: MusicInfoOnline[]
  loader?: PlaylistLoader
  /**
   * 是否请求「全屏详情」（让宿主首页顶栏让开）。
   * ⚠️ 2026-11-03：「我的列表」是**页内整页**用法，它自己就是导航页的内容，
   * 一旦请求让开会把宿主那条顶栏（含「搜索歌单内的歌曲」GlobalSearch）一起藏掉 ——
   * 用户开旧版抽屉样式后尤其明显（顶栏直接没了、搜索没了）。那种用法传 false。
   */
  fullscreen?: boolean
}) => {
  const musicListRef = useRef<MusicListType>(null)
  const [detailInfo, setDetailInfo] = useState<DetailInfo>({
    name: info.name,
    desc: info.desc || '',
    playCount: info.play_count || '',
    imgUrl: info.img,
    userId: info.userId,
    total: Number(info.total) || 0,
  })
  const [showSearchBar, setShowSearchBar] = useState(false)
  const [searchText, setSearchText] = useState('')
  const [isFuzzySearch, setIsFuzzySearch] = useState(true)
  const [isMultiSelectMode, setIsMultiSelectMode] = useState(false)
  const playlists = useWySubscribedPlaylists()
  const isInitialMount = useRef(true)
  const loggedInUserId = useWyUid()
  const playerMusicInfo = usePlayerMusicInfo()
  const initialScrollDoneRef = useRef(false)
  const theme = useTheme()
  const pageBaseColor = useDetailPageBaseColor(detailInfo.imgUrl)
  /** 自带返回键只属于「覆盖层」形态：页内整页用法（fullscreen=false）由宿主顶栏负责导航 */
  const showBackButton = Boolean(onBack) && fullscreen
  const statusBarHeight = useStatusbarHeight()
  const isDetailOverlay = Boolean(onBack)

  const overlayNavIdRef = useRef<string | null>(null)
  useLayoutEffect(() => {
    if (!isDetailOverlay || !fullscreen) return
    const navId = commonState.navActiveId
    overlayNavIdRef.current = navId
    requestFullscreenDetail(navId)
    return () => {
      releaseFullscreenDetail(navId)
      overlayNavIdRef.current = null
    }
  }, [isDetailOverlay, fullscreen])
  useEffect(() => {
    if (!showPlaylistTitle) return
    setPlaylistTitle(info.name)
    return () => setPlaylistTitle(playlistTitleFallback)
  }, [info.name, playlistTitleFallback, showPlaylistTitle])

  const handleBack = onBack
  const edgeSwipeResponder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => false,
        onMoveShouldSetPanResponderCapture: (_event, gestureState) =>
          Boolean(handleBack) &&
          gestureState.x0 <= 30 &&
          gestureState.dx > 8 &&
          Math.abs(gestureState.dx) > Math.abs(gestureState.dy),
        onPanResponderRelease: (_event, gestureState) => {
          const shouldExit =
            Boolean(handleBack) &&
            gestureState.dx > 50 &&
            Math.abs(gestureState.dx) > Math.abs(gestureState.dy) * 1.5
          if (shouldExit && handleBack) handleBack()
        },
      }),
    [handleBack, info.id, info.source]
  )

  const refreshList = useCallback(
    (isRefresh = false) => {
      console.log(
        `[歌单加载] 详情页刷新触发 source=${info.source} id=${info.id} isRefresh=${isRefresh}`
      )
      musicListRef.current
        ?.loadList(info.source, info.id, isRefresh)
        .then((detail) => {
          setDetailInfo((prev) => ({ ...detail, imgUrl: detail.imgUrl || prev.imgUrl }))
        })
        .catch((err) => {
          console.error(
            `[歌单详情页 ✗] refreshList 失败 source=${info.source} id=${info.id} isRefresh=${isRefresh}：name=${
              err?.name
            } message=${err?.message} stack=${err?.stack}`,
            err instanceof Error ? err.message : err
          )
        })
    },
    [info.source, info.id]
  )

  useEffect(() => {
    const handleJumpPosition = () => {
      let listId = playerState.playMusicInfo.listId
      if (listId === LIST_IDS.TEMP) listId = listState.tempListMeta.id
      if (listId !== `${info.source}__${info.id}`) return
      const musicInfo = playerState.playMusicInfo.musicInfo
      if (musicInfo) {
        musicListRef.current?.scrollToInfo(musicInfo as LX.Music.MusicInfoOnline)
      }
    }
    global.app_event.on('jumpListPosition', handleJumpPosition)
    return () => {
      global.app_event.off('jumpListPosition', handleJumpPosition)
    }
  }, [info.id, info.source])

  useEffect(() => {
    if (useLocalData) {
      console.log(
        `[歌单加载] local mode active, skip online fetch source=${info.source} id=${info.id}`
      )
      return
    }
    refreshList(false)
  }, [refreshList, useLocalData])

  useEffect(() => {
    if (!useLocalData) return
    console.log(`[歌单加载] local mode feed count=${localMusics?.length ?? 0}`)
    const detail = musicListRef.current?.loadLocalList(localMusics ?? [])
    if (detail) setDetailInfo((prev) => ({ ...detail, imgUrl: detail.imgUrl || prev.imgUrl }))
  }, [useLocalData, localMusics])

  useEffect(() => {
    if (!useLocalData) return
    /*
      ⚠️ 2026-11-03 修「网易每日推荐显示成 QQ 官方歌单」：
      `detailInfo` 是**跨歌单复用**的 state，之前这里只覆盖了 name / desc / imgUrl，
      作者（`author`）、头像、播放量（`playCount`）、userId 会**保留上一个歌单的值** ——
      先看 QQ 每日推荐、再打开网易每日推荐，就会显示"QQ音乐官方歌单 / 播放 124"。
      本地/临时歌单没有这些字段，必须**显式清空**，不能靠 prev 兜底。
    */
    setDetailInfo((prev) => ({
      ...prev,
      name: info.name || prev.name,
      desc: info.desc || '',
      author: info.author || '',
      authorAvatar: '',
      playCount: info.play_count || '',
      userId: '',
      imgUrl: info.img || '',
    }))
  }, [useLocalData, info])

  useEffect(() => {
    if (!info.img) return
    setDetailInfo((prev) => (prev.imgUrl ? prev : { ...prev, imgUrl: info.img as string }))
  }, [info.img])

  useEffect(() => {
    if (useLocalData) return
    // Normalize ID for event matching: strip all known prefixes so different ID formats match
    const normalizeId = (id: string) =>
      id.toString().replace('kg__', '').replace('collection_', '').replace('id_', '')

    const handlePlaylistUpdate = ({
      source,
      listId,
      addedSong,
    }: {
      source: string
      listId: string
      addedSong?: any
    }) => {
      if (info.source === source && normalizeId(info.id) === normalizeId(listId)) {
        if (addedSong) {
          musicListRef.current?.addSongToList(addedSong)
        } else {
          setTimeout(() => {
            refreshList(true)
          }, 100)
        }
      }
    }
    global.app_event.on('playlist_updated', handlePlaylistUpdate)
    return () => {
      global.app_event.off('playlist_updated', handlePlaylistUpdate)
    }
  }, [info.id, info.source, refreshList, useLocalData])

  useEffect(() => {
    const onBackPress = () => {
      if (overlayNavIdRef.current && commonState.navActiveId !== overlayNavIdRef.current) {
        return false
      }
      const lastScreen = commonState.componentIds[commonState.componentIds.length - 1]

      if (lastScreen && lastScreen.name !== COMPONENT_IDS.home) {
        return false
      }

      if (!handleBack) return false
      handleBack()
      return true
    }
    const subscription = BackHandler.addEventListener('hardwareBackPress', onBackPress)
    return () => subscription.remove()
  }, [handleBack])

  useEffect(() => {
    if (isInitialMount.current) {
      isInitialMount.current = false
      return
    }
    const updatedPlaylist = playlists.find((p) => String(p.id) === String(info.id))
    if (!updatedPlaylist) {
      return
    }
    if (
      updatedPlaylist.name !== detailInfo.name ||
      (updatedPlaylist.description !== detailInfo.desc && updatedPlaylist.description != null)
    ) {
      setDetailInfo((prev) => ({
        ...prev,
        name: updatedPlaylist.name,
        desc: updatedPlaylist.description || '',
      }))
    }
  }, [playlists, handleBack, info.id, detailInfo.name, detailInfo.desc])

  useEffect(() => {
    if (initialScrollToInfo && detailInfo.total > 0 && !initialScrollDoneRef.current) {
      initialScrollDoneRef.current = true
      setTimeout(() => {
        musicListRef.current?.scrollToInfo(initialScrollToInfo)
      }, 300)
    }
  }, [detailInfo.total, initialScrollToInfo])

  const handleToggleSearch = useCallback(() => {
    setShowSearchBar((prev) => {
      if (prev) {
        setSearchText('')
        setIsFuzzySearch(true)
      } else {
        musicListRef.current?.scrollToTop(false)
      }
      return !prev
    })
  }, [])

  const handleSearchTextChanged = useCallback((text: string) => {
    setSearchText(text)
  }, [])

  const handleToggleSearchMode = useCallback(() => {
    setIsFuzzySearch((prev) => {
      toast(prev ? '精确搜索' : '模糊搜索')
      return !prev
    })
  }, [])

  const handleMultiSelectModeChange = useCallback((isMulti: boolean) => {
    setIsMultiSelectMode(isMulti)
    if (!isMulti) {
      setIsSelectAll(false)
      setSelectMode('single')
    }
  }, [])

  const [selectMode, setSelectMode] = useState<'single' | 'range'>('single')
  const [isSelectAll, setIsSelectAll] = useState(false)

  const handleSwitchSelectMode = useCallback((mode: 'single' | 'range') => {
    setSelectMode(mode)
    musicListRef.current?.switchSelectMode(mode)
  }, [])

  const handleSelectAll = useCallback((isAll: boolean) => {
    setIsSelectAll(isAll)
    musicListRef.current?.selectAll(isAll)
  }, [])

  const handleSelectAllStateChange = useCallback((isAll: boolean) => {
    setIsSelectAll(isAll)
  }, [])

  const handleExitSelectMode = useCallback(() => {
    musicListRef.current?.exitMultiSelectMode()
  }, [])

  const handleBatchDownload = useCallback(() => {
    musicListRef.current?.batchDownload()
  }, [])

  const handleBatchOperate = useCallback(() => {
    musicListRef.current?.enterMultiSelectMode()
  }, [])

  const handleAddToSheet = useCallback(() => {
    musicListRef.current?.addAllToSheet()
  }, [])

  const ListHeaderComponent = useMemo(
    () => (
      <ListHeader
        detailInfo={detailInfo}
        info={info}
        onBack={handleBack}
        showSearchBar={showSearchBar}
        searchText={searchText}
        isFuzzySearch={isFuzzySearch}
        onToggleSearch={handleToggleSearch}
        onSearchTextChanged={handleSearchTextChanged}
        onToggleSearchMode={handleToggleSearchMode}
        onBatchOperate={handleBatchOperate}
        onAddToSheet={handleAddToSheet}
        useLocalData={useLocalData}
      />
    ),
    [
      detailInfo,
      info,
      handleBack,
      showSearchBar,
      searchText,
      isFuzzySearch,
      handleToggleSearch,
      handleSearchTextChanged,
      handleToggleSearchMode,
      handleBatchOperate,
      handleAddToSheet,
      useLocalData,
    ]
  )

  const handleListUpdate = useCallback((newList: LX.Music.MusicInfoOnline[]) => {
    setDetailInfo((prev) => ({
      ...prev,
      total: newList.length,
    }))
  }, [])

  return (
    <View
      style={[styles.root, { backgroundColor: pageBaseColor }]}
      {...edgeSwipeResponder.panHandlers}
    >
      <HeroWashBackground pic={detailInfo.imgUrl} />
      <ListInfoContext.Provider value={info}>
        <MusicList
          ref={musicListRef}
          playingId={playerMusicInfo.id}
          componentId={commonState.componentIds[commonState.componentIds.length - 1]?.id}
          isCreator={true}
          searchText={searchText}
          isFuzzySearch={isFuzzySearch}
          useLocalData={useLocalData}
          onListUpdate={handleListUpdate}
          onMultiSelectModeChange={handleMultiSelectModeChange}
          onSelectAllChange={handleSelectAllStateChange}
          hideMultipleModeBar={true}
          loader={loader}
          ListHeaderComponent={ListHeaderComponent}
        />
      </ListInfoContext.Provider>
      {showBackButton ? (
        <View
          style={[styles.backButtonWrap, { paddingTop: statusBarHeight }]}
          pointerEvents="box-none"
        >
          <TouchableOpacity
            activeOpacity={0.6}
            onPress={onBack}
            accessibilityRole="button"
            style={[
              styles.backBtn,
              { backgroundColor: theme['c-surface'], borderColor: theme['c-surface-border'] },
            ]}
          >
            <Icon name="chevron-left" size={18} color={theme['c-font']} />
          </TouchableOpacity>
        </View>
      ) : null}
      <FloatingMultiSelectBar
        visible={isMultiSelectMode}
        selectMode={selectMode}
        isSelectAll={isSelectAll}
        onSwitchMode={handleSwitchSelectMode}
        onSelectAll={handleSelectAll}
        onExitSelectMode={handleExitSelectMode}
        onDownload={handleBatchDownload}
      />
    </View>
  )
}

const styles = createStyle({
  root: {
    flex: 1,
  },
  backButtonWrap: {
    position: 'absolute',
    top: 0,
    left: 0,
    zIndex: 10,
    paddingLeft: 12,
    paddingBottom: 8,
  },
  backBtn: {
    width: 34,
    height: 34,
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
  },
  container: {
    width: '100%',
  },
  content: {
    width: '100%',
    paddingHorizontal: 9,
    paddingBottom: 10,
  },
})
