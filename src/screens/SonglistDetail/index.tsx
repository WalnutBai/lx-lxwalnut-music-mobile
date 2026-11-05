import { useEffect, useLayoutEffect, useRef, useState, useMemo, useCallback } from 'react'
import { BackHandler, PanResponder } from 'react-native'
import MusicList, { type MusicListType, type PlaylistLoader } from './MusicList'
import type { ListInfoItem } from '@/store/songlist/state'
import { ListInfoContext } from './state'
import ActionBar from './ActionBar'
import { DetailHeader, DetailPageShell } from './DetailPageFrame'

import PlaylistInfoCard from '@/components/PlaylistInfoCard'
import DetailSearchBar from '@/components/DetailSearchBar'
import { SelectionActionChips } from '@/components/Selection/SelectionContext'
import { NAV_SHEAR_NATIVE_IDS } from '@/config/constant'
import { toast } from '@/utils/tools'
import { useWindowSize } from '@/utils/hooks'
import { useStatusbarHeight } from '@/store/common/hook'
import { useI18n } from '@/lang'
import useDetailPageBaseColor from '@/utils/hooks/useDetailPageBaseColor'

import { setPlaylistTitle, requestFullscreenDetail, releaseFullscreenDetail } from '@/core/common'
import commonState from '@/store/common/state'
import { useIsWyPlaylistSubscribed, useWySubscribedPlaylists, useWyUid } from '@/store/user/hook'
import wyApi from '@/utils/musicSdk/wy/user'
import { addWySubscribedPlaylist, removeWySubscribedPlaylist } from '@/store/user/action'
import { COMPONENT_IDS } from '@/config/constant'
import { type DetailInfo } from './state'
import songlistState from '@/store/songlist/state'
import { SOURCE_BRAND_COLORS } from '@/config/constant'
import { usePlayerMusicInfo } from '@/store/player/hook.ts'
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
    <DetailHeader
      paddingTop={statusBarHeight + (showBackButton ? 0 : isLandscape ? 8 : 16)}
      search={
        <DetailSearchBar
          placeholder="搜索歌单中的歌曲"
          value={searchText}
          onChangeText={onSearchTextChanged}
          isFuzzySearch={isFuzzySearch}
          onToggleSearchMode={onToggleSearchMode}
        />
      }
      isLandscape={isLandscape}
      showSearchBar={showSearchBar}
      searchText={searchText}
      onSearchTextChanged={onSearchTextChanged}
      isFuzzySearch={isFuzzySearch}
      onToggleSearchMode={onToggleSearchMode}
      card={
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
      }
      panel={
        <>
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
          <SelectionActionChips />
        </>
      }
    />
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
  showBack = false,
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
  /**
   * 只控制「是否显示自带返回键」，**不**触发 `requestFullscreenDetail`。
   *
   * 为什么要有它（2026-11-03 侧边栏失效根因）：
   * `fullscreen` 同时管两件事 —— 返回键 + 把当前 nav 的全屏计数 +1。
   * v3「我的」页内嵌详情为了拿返回键，把 `fullscreen` 设成了 true，
   * 于是每进一次歌单就给当前 nav 加一次计数；详情页是覆盖层、卸载时机不可靠，
   * 一旦漏掉 `release`，`isFullscreenDetail` 永远为真 → 抽屉被 `locked-closed` 永久锁死
   * （用户日志：`openDrawer 请求 lockMode=locked-closed openRef=false`）。
   * 现在返回键走这个独立开关，`fullscreen` 只用于真正的整屏页。
   */
  showBack?: boolean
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
  const playlists = useWySubscribedPlaylists()
  const isInitialMount = useRef(true)
  const loggedInUserId = useWyUid()
  const playerMusicInfo = usePlayerMusicInfo()
  /** Id of the list already scrolled to `initialScrollToInfo`. */
  const initialScrollDoneRef = useRef('')
  const pageBaseColor = useDetailPageBaseColor(detailInfo.imgUrl)
  /** 自带返回键只属于「覆盖层」形态：页内整页用法（fullscreen=false）由宿主顶栏负责导航 */
  const showBackButton = Boolean(onBack) && (fullscreen || showBack)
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
    // Track per list: the same overlay can switch to another list without remounting.
    if (!initialScrollToInfo || !detailInfo.total) return
    if (initialScrollDoneRef.current === info.id) return
    if (!songlistState.listDetailInfo.list.some((m) => m.id === initialScrollToInfo.id)) return
    initialScrollDoneRef.current = info.id
    setTimeout(() => {
      musicListRef.current?.scrollToInfo(initialScrollToInfo)
    }, 300)
  }, [detailInfo.total, initialScrollToInfo, info.id])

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
    musicListRef.current?.exitMultiSelectMode()
    setSearchText(text)
  }, [])

  const handleToggleSearchMode = useCallback(() => {
    setIsFuzzySearch((prev) => {
      toast(prev ? '精确搜索' : '模糊搜索')
      return !prev
    })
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
    <DetailPageShell
      pageBaseColor={pageBaseColor}
      heroPic={detailInfo.imgUrl}
      statusBarHeight={statusBarHeight}
      showBackButton={showBackButton}
      onBack={onBack}
      panHandlers={edgeSwipeResponder.panHandlers}
    >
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
          loader={loader}
          ListHeaderComponent={ListHeaderComponent}
          isOverlay={isDetailOverlay}
        />
      </ListInfoContext.Provider>
    </DetailPageShell>
  )
}
