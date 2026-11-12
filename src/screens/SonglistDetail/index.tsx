import { useEffect, useLayoutEffect, useRef, useState, useMemo, useCallback } from 'react'
import { BackHandler, PanResponder } from 'react-native'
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
import listState from '@/store/list/state'
import CollectChoiceSheet, { type CollectChoiceSheetType } from '@/components/CollectChoiceSheet'
import { findCollectedList, handleCollect } from './listAction'
import { DetailHeader, DetailPageShell } from './DetailPageFrame'

import PlaylistInfoCard from '@/components/PlaylistInfoCard'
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
import { useSettingValue } from '@/store/setting/hook'
import wyApi from '@/utils/musicSdk/wy/user'
import txUserApi from '@/utils/musicSdk/tx/user'
import kgUserApi from '@/utils/musicSdk/kg/user'
import settingState from '@/store/setting/state'
import {
  addWySubscribedPlaylist,
  removeWySubscribedPlaylist,
  setTxSubscribedPlaylists,
} from '@/store/user/action'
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
  /** 支持平台收藏：点击按钮时打开「本地 / 平台」选择弹层 */
  onOpenCollectChoice?: (options: { localLabel: string }) => void
  /** 不支持平台收藏：点击按钮直接执行本地副本收藏 */
  onCollectLocal?: () => void
  /** 「我的」页的收藏歌单：按钮固定为「更新歌单」 */
  collectedView?: boolean
  /** 「更新歌单」动作 */
  onUpdate?: () => void
  useLocalData: boolean
}) => {
  const t = useI18n()
  const { width: winWidth, height: winHeight } = useWindowSize()
  const statusBarHeight = useStatusbarHeight()
  const loggedInUserId = useWyUid()
  const wySubscribed = useIsWyPlaylistSubscribed(info.id)
  /*
    2026-11-05 user requirement: NetEase / QQ / KuGou may all collect a playlist to the platform.
    NetEase has a subscription store, so it knows whether a playlist is already collected;
    QQ / KuGou have none, so the outcome of this session's action is kept in local state.
  */
  const [txKgSubscribed, setTxKgSubscribed] = useState(false)
  const isSubscribed = info.source === 'wy' ? wySubscribed : txKgSubscribed
  const txCookie = useSettingValue('common.tx_cookie')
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

  /** 支持平台收藏且可用（点击弹「本地 / 平台」二选一）：网易 / QQ */
  const collectSheetRef = useRef<CollectChoiceSheetType>(null)

  const platformCollectEnabled =
    showSubscribeButton && (info.source === 'wy' || info.source === 'tx')
  /** 非支持平台来源（酷狗 / 酷我 / 咪咕…）：不显示 ♡，按钮为本地副本收藏 */
  const isPlatformCollectSource = info.source === 'wy' || info.source === 'tx'
  /** 非支持平台：是否已有本地副本（按钮文案「存到本地」/「更新本地」） */
  const localCollectedState = useMemo(
    () => Boolean(findCollectedList(info.id, info.source)),
    [info.id, info.source]
  )

  /** 点击♡：弹「本地 / 平台」选择彂（仅支持平台） */

  /** QQ subscribed playlists -> store mapping (same field shape as the My page / playlist manage) */
  const mapTxPlaylists = useCallback(
    (playlists: any[]) =>
      playlists.map((p: any) => ({
        id: `tx__${p.id}`,
        name: p.name,
        cover: p.cover,
        songCount: p.songCount,
        creator: { nickname: p.creator?.nickname ?? 'QQ音乐' },
        dirid: p.dirid,
        tid: p.tid,
        desc: p.desc,
        isFavorites: p.isFavorites,
        isCollected: p.isCollected,
      })),
    []
  )

  /**
   * Pull QQ subscribed playlists once (self-created + collected), write them back to the store,
   * and verify whether one playlist really is collected.
   *
   * 2026-11-05 fix for "collect on QQ succeeds but verification never finds it":
   * `txUserApi.getUserPlaylists()` hits `fcg_user_created_diss`, i.e. self-created playlists only,
   * which never contain somebody else's playlist, so a lookup there always comes back empty.
   * The collected list must come from `getFavPlaylists()` (`PlaylistFavRead`, the pair of
   * `favPlaylist`).
   * @returns whether the playlist was found in the collected list
   */
  const syncTxPlaylists = useCallback(
    async (expectPlaylistId?: number) => {
      const [created, fav] = await Promise.all([
        txUserApi.getUserPlaylists().catch((err: any) => {
          console.warn(`[ACCOUNT] favlist_created_failed platform=tx reason=${err?.message ?? err}`)
          return [] as any[]
        }),
        txUserApi.getFavPlaylists(1, 200).catch((err: any) => {
          console.warn(`[ACCOUNT] favlist_fav_failed platform=tx reason=${err?.message ?? err}`)
          return { list: [] as any[], total: 0 }
        }),
      ])
      const favList: any[] = (fav as any)?.list ?? []
      // Merge back: self-created (isCollected=false) + collected (isCollected=true)
      const mapped = mapTxPlaylists([...(created ?? []), ...favList])
      setTxSubscribedPlaylists(mapped)

      let found = false
      if (expectPlaylistId != null) {
        found = favList.some((p) => String(p.id) === String(expectPlaylistId))
        console.log(
          `[ACCOUNT] fav_verify platform=tx playlistId=${expectPlaylistId} created=${(created ?? []).length} fav_total=${(fav as any)?.total ?? favList.length} found_in_fav=${found}`
        )
      } else {
        console.log(
          `[ACCOUNT] favlist_synced platform=tx created=${(created ?? []).length} fav=${favList.length}`
        )
      }
      return found
    },
    [mapTxPlaylists]
  )

  /*
    Show the real collected state when the playlist opens. It used to live only in this
    session's local state, so "just collected it, reopen, it is gone" was the visible result.
    Only applies to a home-recommend playlist (`showSubscribe`) on QQ.
  */
  useEffect(() => {
    if (!showSubscribe || info.source !== 'tx') return
    const numericId = Number(String(info.id).split('__').pop())
    if (!Number.isFinite(numericId) || numericId <= 0) return
    let cancelled = false
    void syncTxPlaylists(numericId)
      .then((collected) => {
        if (cancelled) return
        console.log(`[ACCOUNT] fav_state_hydrated platform=tx playlistId=${numericId} collected=${collected}`)
        setTxKgSubscribed(collected)
      })
      .catch((err: any) => {
        console.warn(`[ACCOUNT] fav_state_failed platform=tx reason=${err?.message ?? err}`)
      })
    return () => {
      cancelled = true
    }
  }, [showSubscribe, info.source, info.id, syncTxPlaylists])

  const toggleSubscribe = useCallback(() => {
    const newSubState = !isSubscribed
    const numericId = Number(String(info.id).split('__').pop())

    // ---- QQ: music.musicasset.PlaylistFavWrite (needs the numeric tid + cookie) ----
    if (info.source === 'tx') {
      if (!Number.isFinite(numericId) || numericId <= 0) {
        toast('这个歌单不支持收藏（缺少 QQ 歌单 id）')
        return
      }
      console.log(
        `[ACCOUNT] fav_request platform=tx playlistId=${numericId} isFav=${newSubState} cookie_len=${String(txCookie).length}`
      )
      txUserApi
        .favPlaylist(numericId, newSubState)
        .then(async (res: any) => {
          console.log(
            `[ACCOUNT] fav_ok platform=tx playlistId=${numericId} isFav=${newSubState} server=${JSON.stringify(res)}`
          )
          setTxKgSubscribed(newSubState)
          // Verify after writing: pull the subscribed list once (which also refreshes the My page)
    // and check that the playlist really is collected.
          try {
            const found = await syncTxPlaylists(numericId)
            if (newSubState && !found) {
              toast('接口返回成功，但 QQ 收藏列表里没找到这个歌单', 'long')
            } else {
              toast(newSubState ? '已收藏到 QQ 音乐' : '已取消收藏')
            }
          } catch (verifyErr: any) {
            console.warn(
              `[ACCOUNT] fav_verify_failed platform=tx reason=${verifyErr?.message ?? verifyErr}`
            )
            toast(newSubState ? '已收藏到 QQ 音乐' : '已取消收藏')
          }
        })
        .catch((err: any) => {
          console.warn(`[ACCOUNT] fav_failed platform=tx reason=${err?.message ?? err}`)
          toast(`操作失败：${err?.message ?? err}`)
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
          setTxKgSubscribed(newSubState)
          toast(newSubState ? '已收藏到酷狗音乐' : '已取消收藏')
        } catch (err: any) {
          console.warn(`[ACCOUNT] fav_failed platform=kg reason=${err?.message ?? err}`)
          toast(`操作失败：${err?.message ?? err}`)
        }
      })()
      return
    }

    // ---- NetEase: subscribe to the account (existing logic, goes through the subscription store) ----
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

  const openCollectChoice = useCallback(
    (options: { localLabel: string }) => {
      console.log(
        `[COLLECT] choice_open source=${info.source} songId=${info.id} local=${options.localLabel}`
      )
      const platformLabel = info.source === 'wy' ? '收藏到网易云音乐' : '收藏到 QQ 音乐'
      collectSheetRef.current?.show(
        { localLabel: options.localLabel, platformLabel },
        (choice) => {
          console.log(`[COLLECT] choice_picked choice=${choice} source=${info.source} id=${info.id}`)
          if (choice === 'local') {
            console.log(`[COLLECT] collect_local start id=${info.id} source=${info.source}`)
            void handleCollect(info.id, info.source, detailInfo.name || info.name)
            return
          }
          console.log(`[COLLECT] collect_platform start id=${info.id} source=${info.source}`)
          toggleSubscribe()
        }
      )
    },
    [info, detailInfo, toggleSubscribe, collectSheetRef]
  )

  return (
    <DetailHeader
      /* 顶部条（返回键 + 搜索框）已由 DetailPageShell 在布局里占位，这里只需常规上边距 */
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
            /*
              ⚠️ 2026-11-07 用户拍板的收藏交互：
              - 支持平台（网易 / QQ）：按钮 = ♡，点击弹「收藏到本地 / 收藏到平台」二选一弹窗；
                亮红 = 已收藏到平台；再点 = 取消平台收藏。
              - 不支持的平台（酷狗 / 酷我 / 咪咕…）：不显示 ♡（没有意义），按钮为纯文字
                「收藏本地 / 更新本地」，点击直接创建/更新本地副本。
              - 本地列表：不显示收藏。
            */
            hideCollect={hideCollect || (info.source as string) === 'local'}
            onLeftPress={
              collectedView ? (
                onUpdate
              ) : platformCollectEnabled ? (
                () =>
                  openCollectChoice({
                    localLabel: localCollectedState ? '更新本地副本' : '收藏到本地',
                  })
              ) : !isPlatformCollectSource ? (
                onCollectLocal
              ) : undefined
            }
            leftLabel={
              collectedView ? (
                '更新歌单'
              ) : platformCollectEnabled ? (
                isSubscribed ? (
                  '已收藏'
                ) : (
                  '收藏歌单'
                )
              ) : !isPlatformCollectSource ? (
                localCollectedState ? (
                  '更新本地'
                ) : (
                  // 2026-11-07 用户要求：这里不叫「存到本地」，统一叫「收藏本地」
                  '收藏本地'
                )
              ) : undefined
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
}: {
  info: ListInfoItem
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
  /** 「我的」页的收藏歌单：按钮固定为「更新歌单」 */
  collectedView?: boolean
}) => {
  const musicListRef = useRef<MusicListType>(null)
  /** 本地列表的「调整位置」「换源」弹窗（原来只在旧版列表页里，共用详情页后搬到这里） */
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
  const playlists = useWySubscribedPlaylists()
  const isInitialMount = useRef(true)
  const loggedInUserId = useWyUid()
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
        `[LIST][load] detail_page_refresh_triggered source=${info.source} id=${info.id} isRefresh=${isRefresh}`
      )
      musicListRef.current
        ?.loadList(info.source, info.id, isRefresh)
        .then((detail) => {
          setDetailInfo((prev) => ({ ...detail, imgUrl: detail.imgUrl || prev.imgUrl }))
        })
        .catch((err) => {
          console.error(
            `[LIST][detail] refresh_failed source=${info.source} id=${info.id} isRefresh=${isRefresh} name=${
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
        `[LIST][load] local mode active, skip online fetch source=${info.source} id=${info.id}`
      )
      return
    }
    refreshList(false)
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

  /** 「更新歌单」：本地副本回源同步；平台歌单重拉接口 */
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
      /*
        ⚠️ 2026-11-10 用户：搜索条要像左边的返回键一样**固定**，不随列表滚动。
        放在 `DetailPageShell` 的绝对定位层（与返回键同一水平带），
        列表头部只留一个同高的占位行，避免第一行被盖住。
      */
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
          loader={loader}
          playListContext={playListContext}
          ListHeaderComponent={ListHeaderComponent}
          isOverlay={isDetailOverlay}
          /* 本地列表（自建 / 收藏副本 / 试听）保留「调整位置」「换源」 */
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
