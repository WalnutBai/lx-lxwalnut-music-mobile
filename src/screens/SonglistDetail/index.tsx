import { useEffect, useLayoutEffect, useRef, useState, useMemo, useCallback } from 'react'
import { BackHandler, PanResponder } from 'react-native'
import { Navigation } from 'react-native-navigation'
import { PLAY_DETAIL_SCREEN } from '@/navigation/screenNames'
import { createPlaybackReturnTracker } from './playbackReturn'
import MusicList, { type MusicListType, type PlaylistLoader } from './MusicList'
import MusicPositionModal, {
  type MusicPositionModalType,
} from '@/screens/Home/Views/Mylist/MusicList/MusicPositionModal'
import MusicToggleModal, {
  type MusicToggleModalType,
} from '@/screens/Home/Views/Mylist/MusicList/MusicToggleModal'
import { handleUpdateMusicPosition } from '@/screens/Home/Views/Mylist/MusicList/listAction'
import type { ListInfoItem } from '@/store/songlist/state'
import { ListInfoContext } from './state'
import ActionBar from './ActionBar'
import syncSourceList from '@/core/syncSourceList'
import {
  arePlatformPlaylistsReady,
  commitPlaylistWrite,
  ensurePlatformPlaylists,
  removePlatformPlaylistFromStore,
} from '@/core/platformPlaylists'
import { capturePlaylistAccount, isCurrentPlaylistAccount } from '@/core/platformPlaylistSession'
import listState from '@/store/list/state'
import CollectChoiceSheet, { type CollectChoiceSheetType } from '@/components/CollectChoiceSheet'
import { findCollectedList, handleCollect } from './listAction'
import { DetailHeader, DetailPageShell } from './DetailPageFrame'

import PlaylistInfoCard from '@/components/PlaylistInfoCard'
import { SelectionActionChips } from '@/components/Selection/SelectionContext'
import { NAV_SHEAR_NATIVE_IDS } from '@/config/constant'
import { toast } from '@/utils/tools'
import { useHorizontalMode } from '@/utils/hooks'
import { useStatusbarHeight } from '@/store/common/hook'
import { useI18n } from '@/lang'
import useDetailPageBaseColor from '@/utils/hooks/useDetailPageBaseColor'

import { setPlaylistTitle, requestFullscreenDetail, releaseFullscreenDetail } from '@/core/common'
import commonState from '@/store/common/state'
import { useIsWyPlaylistSubscribed, useTxSubscribedPlaylists, useWyUid } from '@/store/user/hook'
import { useSettingValue } from '@/store/setting/hook'
import wyApi from '@/utils/musicSdk/wy/user'
import txUserApi from '@/utils/musicSdk/tx/user'
import kgUserApi from '@/utils/musicSdk/kg/user'
import settingState from '@/store/setting/state'
import userState from '@/store/user/state'
import { addWySubscribedPlaylist, addTxSubscribedPlaylist } from '@/store/user/action'
import { COMPONENT_IDS } from '@/config/constant'
import { type DetailInfo } from './state'
import songlistState from '@/store/songlist/state'
import { getListDetail } from '@/core/songlist'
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
  hideCollect,
  showSubscribe,
  onOpenCollectChoice,
  onCollectLocal,
  collectedView,
  onUpdate,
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
  /**
   * Hide the "collect playlist" affordance.
   * 2026-11-05 user requirement: inside the home surface a playlist keeps only "play all",
   * never a collect action.
   */
  hideCollect: boolean
  /** Allow "collect to platform" (home recommend passes true; default stays NetEase only) */
  showSubscribe: boolean
  onOpenCollectChoice?: (options: { localLabel: string }) => void
  onCollectLocal?: () => void
  collectedView?: boolean
  onUpdate?: () => void
  useLocalData: boolean
}) => {
  const t = useI18n()
  const isLandscape = useHorizontalMode()
  const statusBarHeight = useStatusbarHeight()
  const loggedInUserId = useWyUid()
  const wySubscribed = useIsWyPlaylistSubscribed(info.id)
  const txPlaylists = useTxSubscribedPlaylists()
  const [kgSubscribed, setKgSubscribed] = useState(false)
  const txCookie = useSettingValue('common.tx_cookie')
  const txPlaylistId = String(info.id).replace(/^tx__/, '')
  const isSubscribed =
    info.source === 'wy'
      ? wySubscribed
      : info.source === 'tx'
        ? Boolean(txCookie) &&
          txPlaylists.some((p) => p.isCollected && String(p.tid) === txPlaylistId)
        : kgSubscribed
  const showBackButton = Boolean(onBack)

  const platformName =
    info.id !== 'personal-daily' && SOURCE_TAG_SOURCES.includes(info.source)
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
    // Default behaviour unchanged: only NetEase, and not a playlist I created myself.
    if (!showSubscribe) return info.source === 'wy' && !isWyCreator
    // Home recommend playlists: all three platforms, but only when signed in (no cookie, no point).
    if (info.source === 'wy') return !isWyCreator
    if (info.source === 'tx') return Boolean(txCookie)
    /*
      2026-11-05 KuGou's collect button is hidden on purpose (user picked plan A).
      KuGou needs the source playlist author's userid and only its detail endpoint carries it;
      that endpoint (`yueku/v9/special/single/...html`) currently answers these playlists with
      HTML instead of JSON, so the userid never arrives, and falling back to our own userid is
      rejected by the server (`error_code=30252`).
      The branch stays: once that endpoint recovers or a new one is wired, return `Boolean(kgCookie)`.
    */
    if (info.source === 'kg') return false
    return false
  }, [showSubscribe, info.source, isWyCreator, txCookie])

  const collectSheetRef = useRef<CollectChoiceSheetType>(null)
  const qqCollectionPending = useRef(false)

  const platformCollectEnabled =
    showSubscribeButton && (info.source === 'wy' || info.source === 'tx')
  const isPlatformCollectSource = info.source === 'wy' || info.source === 'tx'
  const localCollectedState = useMemo(
    () => Boolean(findCollectedList(info.id, info.source)),
    [info.id, info.source]
  )

  const toggleSubscribe = useCallback(() => {
    const newSubState = !isSubscribed
    const numericId = Number(String(info.id).split('__').pop())

    // ---- QQ: music.musicasset.PlaylistFavWrite (needs the numeric tid + cookie) ----
    if (info.source === 'tx') {
      if (!Number.isFinite(numericId) || numericId <= 0) {
        toast('这个歌单不支持收藏（缺少 QQ 歌单 id）')
        return
      }
      if (qqCollectionPending.current) return
      qqCollectionPending.current = true
      const account = capturePlaylistAccount('tx')
      void (async () => {
        if (!arePlatformPlaylistsReady(account, false))
          await ensurePlatformPlaylists('tx', false, account)
        if (!isCurrentPlaylistAccount(account) || !arePlatformPlaylistsReady(account, false)) return
        const add = !userState.tx_subscribed_playlists.some(
          (p) => p.isCollected && Number(p.tid) === numericId
        )
        await txUserApi.favPlaylist(numericId, add)
        if (
          !commitPlaylistWrite(account, () => {
            if (add) {
              addTxSubscribedPlaylist({
                id: 'tx__' + numericId,
                tid: numericId,
                dirid: 0,
                name: detailInfo.name,
                cover: detailInfo.imgUrl || '',
                songCount: Number(info.total) || 0,
                desc: detailInfo.desc,
                isFavorites: false,
                isCollected: true,
              })
            } else removePlatformPlaylistFromStore('tx', numericId, true)
          })
        )
          return
        toast(add ? '已收藏到 QQ 音乐' : '已取消收藏')
      })()
        .catch((err: unknown) => {
          if (isCurrentPlaylistAccount(account))
            toast('操作失败：' + (err instanceof Error ? err.message : String(err)))
        })
        .finally(() => {
          qqCollectionPending.current = false
        })
      return
    }

    // ---- KuGou: user.subscribePlaylist needs the playlist author's userid + numeric playlist id ----
    if (info.source === 'kg') {
      const cookie = String(settingState.setting['common.kg_cookie'] ?? '')
      /*
        2026-11-05 fix for "collecting on KuGou only shows 'loading playlist info' and then
        nothing":
        1. The detail request may hit the **store cache**, whose older payload has no `userId`,
           so `detailInfo.userId` cannot be used directly: fetch the detail once to fill in the
           author id.
        2. KuGou playlist ids look like `id_3328675`, and `Number()` turns that into NaN, so the
           `id_` prefix has to be stripped first.
      */
      const kgListId = Number(String(info.id).replace(/^id_/, '').split('__').pop())
      console.log(
        `[ACCOUNT] fav_request platform=kg playlistId=${info.id} isFav=${newSubState} cookie_len=${cookie.length} detailUserId=${detailInfo.userId ?? 'none'}`
      )
      void (async () => {
        try {
          let authorId = Number(detailInfo.userId)
          if (!Number.isFinite(authorId) || authorId <= 0) {
            console.log(
              `[ACCOUNT] fav_author_missing platform=kg playlistId=${info.id} action=refetch_detail`
            )
            const detail = await getListDetail(info.id, 'kg', 1, true)
            authorId = Number((detail as any)?.info?.userId)
            console.log(`[ACCOUNT] fav_author_fetched platform=kg authorId=${authorId || 'none'}`)
          }
          if (!Number.isFinite(authorId) || authorId <= 0) {
            // When the detail endpoint answers with HTML and the author userid cannot be read, our own
            // userid is never substituted for it: the server rejects that with 30252 every time.
            console.warn(
              `[ACCOUNT] fav_blocked platform=kg playlistId=${kgListId} reason=author_unknown`
            )
            toast('酷狗没有返回该歌单的作者信息，暂时无法收藏')
            return
          }
          if (!Number.isFinite(kgListId) || kgListId <= 0) {
            toast('这个歌单不支持收藏（缺少酷狗歌单 id）')
            return
          }
          if (newSubState) {
            await kgUserApi.subscribePlaylist(cookie, {
              name: detailInfo.name,
              list_create_userid: authorId,
              list_create_listid: kgListId,
            })
          } else {
            await kgUserApi.unsubscribePlaylist(cookie, kgListId)
          }
          console.log(
            `[ACCOUNT] fav_ok platform=kg playlistId=${kgListId} isFav=${newSubState} authorId=${authorId}`
          )
          setKgSubscribed(newSubState)
          toast(newSubState ? '已收藏到酷狗音乐' : '已取消收藏')
        } catch (err: any) {
          console.warn(`[ACCOUNT] fav_failed platform=kg reason=${err?.message ?? err}`)
          toast(`操作失败：${err?.message ?? err}`)
        }
      })()
      return
    }

    const account = capturePlaylistAccount('wy')
    wyApi
      .subPlaylist(String(info.id), newSubState, account)
      .then(() => {
        if (
          !commitPlaylistWrite(account, () => {
            if (newSubState) {
              addWySubscribedPlaylist({
                id: info.id,
                userId: Number(detailInfo.userId),
                name: detailInfo.name,
                coverImgUrl: detailInfo.imgUrl || '',
                trackCount: Number(info.total) || 0,
              })
            } else {
              removePlatformPlaylistFromStore('wy', info.id, true)
            }
          })
        )
          return
        toast(newSubState ? '收藏成功' : '取消收藏成功')
      })
      .catch((err: unknown) => {
        if (isCurrentPlaylistAccount(account))
          toast('操作失败：' + (err instanceof Error ? err.message : String(err)))
      })
  }, [isSubscribed, info, detailInfo])

  const openCollectChoice = useCallback(
    (options: { localLabel: string }) => {
      console.log(
        `[COLLECT] choice_open source=${info.source} songId=${info.id} local=${options.localLabel}`
      )
      const platformLabel = info.source === 'wy' ? '收藏到网易云音乐' : '收藏到 QQ 音乐'
      collectSheetRef.current?.show({ localLabel: options.localLabel, platformLabel }, (choice) => {
        console.log(`[COLLECT] choice_picked choice=${choice} source=${info.source} id=${info.id}`)
        if (choice === 'local') {
          console.log(`[COLLECT] collect_local start id=${info.id} source=${info.source}`)
          void handleCollect(info.id, info.source, detailInfo.name || info.name)
          return
        }
        console.log(`[COLLECT] collect_platform start id=${info.id} source=${info.source}`)
        toggleSubscribe()
      })
    },
    [info, detailInfo, toggleSubscribe, collectSheetRef]
  )

  return (
    <DetailHeader
      paddingTop={isLandscape ? 8 : 16}
      isLandscape={isLandscape}
      showSearchBar={showSearchBar}
      searchText={searchText}
      onSearchTextChanged={onSearchTextChanged}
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
            /*
              2026-11-05: in home mode (`showSubscribe`) the left "collect playlist" button *is*
              the platform collect, so its visibility must follow `showSubscribeButton` (whether
              this platform can collect at all). Otherwise KuGou hides the heart while the big
              left button stays and fails on every tap.
            */
            hideCollect={hideCollect || (info.source as string) === 'local'}
            onLeftPress={
              collectedView
                ? onUpdate
                : platformCollectEnabled
                  ? () =>
                      openCollectChoice({
                        localLabel: localCollectedState ? '更新本地副本' : '收藏到本地',
                      })
                  : !isPlatformCollectSource
                    ? onCollectLocal
                    : undefined
            }
            leftLabel={
              collectedView
                ? '更新歌单'
                : platformCollectEnabled
                  ? isSubscribed
                    ? '已收藏'
                    : '收藏歌单'
                  : !isPlatformCollectSource
                    ? localCollectedState
                      ? '更新本地'
                      : '收藏本地'
                    : undefined
            }
            isCollectedOverride={
              collectedView ? true : platformCollectEnabled ? isSubscribed : undefined
            }
            collectIcon={platformCollectEnabled || !showSubscribe ? undefined : false}
            onAddToSheet={onAddToSheet}
            onBatchOperate={onBatchOperate}
            onSearchPress={onToggleSearch}
            useLocalData={useLocalData}
            onSubscribePress={showSubscribeButton ? toggleSubscribe : undefined}
            isSubscribed={isSubscribed}
          />
          <SelectionActionChips />
          <CollectChoiceSheet ref={collectSheetRef} />
        </>
      }
    />
  )
}

export default ({
  info,
  componentId,
  onBack,
  initialScrollToInfo,
  showPlaylistTitle = false,
  playlistTitleFallback = null,
  useLocalData = false,
  hideCollect = false,
  showSubscribe = false,
  localMusics,
  loader,
  playListContext = 'playlist',
  fullscreen = true,
  showBack = false,
  collectedView = false,
  onRemoveMusic,
}: {
  info: ListInfoItem
  componentId?: string
  onBack?: () => void
  initialScrollToInfo: MusicInfoOnline | null
  showPlaylistTitle?: boolean
  playlistTitleFallback?: string | null
  useLocalData?: boolean
  /** Hide the "collect playlist" affordance (a playlist inside home keeps play-all only) */
  hideCollect?: boolean
  /** Allow "collect to platform" (NetEase / QQ / KuGou; home recommend passes true) */
  showSubscribe?: boolean
  localMusics?: MusicInfoOnline[]
  loader?: PlaylistLoader
  /** `leaderboard` picks the leaderboard click setting instead of the playlist one. */
  playListContext?: 'playlist' | 'leaderboard'
  fullscreen?: boolean
  showBack?: boolean
  collectedView?: boolean
  onRemoveMusic?: (ids: string[]) => void | Promise<void>
}) => {
  const musicListRef = useRef<MusicListType>(null)
  const musicPositionModalRef = useRef<MusicPositionModalType>(null)
  const musicToggleModalRef = useRef<MusicToggleModalType>(null)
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
  const playerMusicInfo = usePlayerMusicInfo()
  /** Id of the list already scrolled to `initialScrollToInfo`. */
  const initialScrollDoneRef = useRef('')
  const pageBaseColor = useDetailPageBaseColor(detailInfo.imgUrl)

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
    setPlaylistTitle(detailInfo.name || info.name)
  }, [detailInfo.name, info.name, showPlaylistTitle])
  useEffect(() => {
    if (!showPlaylistTitle) return
    return () => setPlaylistTitle(playlistTitleFallback)
  }, [playlistTitleFallback, showPlaylistTitle])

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

  const detailRef = useRef({ source: info.source, id: info.id })
  const seedIdentity = useRef({ source: info.source, id: info.id })
  detailRef.current = { source: info.source, id: info.id }
  useLayoutEffect(() => {
    if (seedIdentity.current.id === info.id && seedIdentity.current.source === info.source) return
    seedIdentity.current = { source: info.source, id: info.id }
    setDetailInfo({
      name: info.name,
      desc: info.desc ?? '',
      playCount: info.play_count ?? '',
      imgUrl: info.img,
      userId: info.userId,
      total: Number(info.total) || 0,
    })
  }, [info])

  const updateDetail = useCallback(
    (detail: DetailInfo | undefined) => {
      if (!detail) return
      const current = detailRef.current
      if (current.id !== info.id || current.source !== info.source) return
      setDetailInfo(detail)
    },
    [info.id, info.source]
  )

  const refreshList = useCallback(
    (force = false) => {
      void musicListRef.current
        ?.loadList(info.source, info.id, force)
        .then(updateDetail)
        .catch((err: unknown) => {
          console.error('[LIST][detail] refresh failed', err instanceof Error ? err.message : err)
        })
    },
    [info.id, info.source, updateDetail]
  )

  const hostId =
    componentId ?? commonState.componentIds.find(({ name }) => name === COMPONENT_IDS.home)?.id
  const hostNavId = useRef(commonState.navActiveId).current
  const isDetailVisible = useCallback(
    () =>
      commonState.componentIds[commonState.componentIds.length - 1]?.id === hostId &&
      (!!componentId || commonState.navActiveId === hostNavId),
    [componentId, hostId, hostNavId]
  )
  useEffect(() => {
    if (!hostId || useLocalData || loader || playListContext !== 'playlist') return
    const navId = commonState.navActiveId
    const onHost = () => !!componentId || commonState.navActiveId === navId
    const last = commonState.componentIds[commonState.componentIds.length - 1]
    const onAppear = createPlaybackReturnTracker(
      hostId,
      PLAY_DETAIL_SCREEN,
      last?.id === hostId && onHost()
    )
    const subscription = Navigation.events().registerComponentDidAppearListener((event) => {
      if (onAppear(event, onHost())) refreshList(true)
    })
    return () => subscription.remove()
  }, [componentId, hostId, loader, playListContext, refreshList, useLocalData])

  useEffect(() => {
    if (useLocalData) {
      console.log(
        `[LIST][load] local mode active, skip online fetch source=${info.source} id=${info.id}`
      )
      return
    }
    refreshList()
  }, [refreshList, useLocalData])

  useEffect(() => {
    if (!useLocalData) return
    console.log(`[LIST][load] local mode feed count=${localMusics?.length ?? 0}`)
    const detail = musicListRef.current?.loadLocalList(localMusics ?? [])
    if (detail) setDetailInfo((prev) => ({ ...detail, imgUrl: detail.imgUrl || prev.imgUrl }))
  }, [useLocalData, localMusics])

  useEffect(() => {
    if (!useLocalData) return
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

  const handleCollectedViewUpdate = useCallback(() => {
    const owned = listState.userList.find((l) => l.id === info.id && l.origin === 'collected')
    if (owned) {
      toast('正在更新歌单…')
      void syncSourceList(owned)
        .then(() => toast('歌单已更新'))
        .catch((err: any) => toast(`更新失败：${err?.message ?? err}`))
      return
    }
    void musicListRef.current?.loadList(info.source, info.id, true)
  }, [info, musicListRef])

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
        hideCollect={hideCollect}
        showSubscribe={showSubscribe}
        onCollectLocal={() => {
          void handleCollect(info.id, info.source, detailInfo.name || info.name)
        }}
        collectedView={collectedView}
        onUpdate={handleCollectedViewUpdate}
        useLocalData={useLocalData}
      />
    ),
    [
      detailInfo,
      info,
      handleBack,
      collectedView,
      handleCollectedViewUpdate,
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
      search={{
        placeholder: '搜索歌单中的歌曲',
        value: searchText,
        onChangeText: handleSearchTextChanged,
      }}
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
          onDetailLoaded={updateDetail}
          isDetailVisible={isDetailVisible}
          loader={loader}
          playListContext={playListContext}
          ListHeaderComponent={ListHeaderComponent}
          isOverlay={isDetailOverlay}
          onChangePosition={
            useLocalData
              ? (selectInfo) => {
                  musicPositionModalRef.current?.show({
                    ...selectInfo,
                    listId: info.id,
                  } as any)
                }
              : undefined
          }
          onToggleSource={
            useLocalData
              ? (selectInfo) => {
                  musicToggleModalRef.current?.show({
                    ...selectInfo,
                    listId: info.id,
                  } as any)
                }
              : undefined
          }
          onRemoveMusic={onRemoveMusic}
        />
        <MusicPositionModal
          ref={musicPositionModalRef}
          onUpdatePosition={(selectInfo, position) => {
            handleUpdateMusicPosition(
              position,
              (selectInfo as any).listId ?? info.id,
              selectInfo.musicInfo,
              selectInfo.selectedList,
              () => {}
            )
          }}
        />
        <MusicToggleModal ref={musicToggleModalRef} />
      </ListInfoContext.Provider>
    </DetailPageShell>
  )
}
