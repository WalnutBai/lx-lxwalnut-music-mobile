import { useOnDemandPlatformPlaylists } from '@/store/user/hook'
import {
  commitPlaylistWrite,
  refreshPlatformLibrary,
  refreshPlatformPlaylists,
} from '@/core/platformPlaylists'
import { capturePlaylistAccount, isCurrentPlaylistAccount } from '@/core/platformPlaylistSession'
import type { PlaylistTrackChanges } from '@/core/playlistTrackChanges'
import { Navigation } from 'react-native-navigation'
import {
  memo,
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react'
import {
  Animated as RNAnimated,
  FlatList,
  Modal,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  useWindowDimensions,
  TouchableOpacity,
  View,
  type ListRenderItem,
} from 'react-native'
import Animated, {
  cancelAnimation,
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withTiming,
} from 'react-native-reanimated'
import { useI18n } from '@/lang'
import SlideInFromRight from '@/components/common/SlideInFromRight'
import { useSurface, useTheme } from '@/store/theme/hook'
import { useNavActiveId, useStatusbarHeight } from '@/store/common/hook'
import { EnterAnimProvider, EnterBlock } from '@/screens/Home/Views/Setting/components/EnterAnim'
import { useMyList } from '@/store/list/hook'
import { useSettingValue } from '@/store/setting/hook'
import {
  usePlatformAccount,
  checkPlatformAccount,
  cancelManualCookieReplacement,
  clearManualPlatformCookie,
  saveManualPlatformCookie,
  type PlatformAccountView,
  type PlatformCookieStatus,
} from '@/core/platformAccount'
import { getListMusics, playOnlineList, updateUserListPosition } from '@/core/list'
import { startRecommendStream } from '@/core/recommendStream'
import { COMPONENT_IDS, LIST_IDS } from '@/config/constant'
import { createStyle, toast } from '@/utils/tools'
import { log } from '@/utils/log'
import { setNavActiveId, updateSetting } from '@/core/common'
import { persistAvatar } from '@/core/localAvatar'
import { getActiveNavId, isOnlinePlaylistNav, registerListOpener } from '@/core/listLocator'
import { logLocateInfo } from '@/core/listLocateLog'
import wyApi from '@/utils/musicSdk/wy'
import txApi from '@/utils/musicSdk/tx'
import {
  getDailyRecommendation,
  getQQDailyCandidatesSnapshot,
  getRecommendationSessionKey,
  getRecommendationDayKey,
  preloadDailyRecommendation,
  subscribeQQDailyCandidates,
} from '@/core/dailyRecommendation'
import { recPlaylistNames, recSongsCache, saveSongsAsPlaylist } from '@/core/recPlaylist'
import { useRecommendationDay } from './recommendationDay'
import { createPlaylistDirectoryRefresh } from './playlistDirectoryRefresh'

import InputItem from '@/screens/Home/Views/Setting/components/InputItem'
import { enqueueWyCookieNativeSync } from '@/screens/Home/Views/Setting/settings/Basic/WyCookie'
import SerpApiKey from '@/screens/Home/Views/Setting/settings/Basic/SerpApiKey'
import Text from '@/components/common/Text'
import Input from '@/components/common/Input'
import FileSelect, { type FileSelectType } from '@/components/common/FileSelect'
import Image from '@/components/common/Image'
import AppLogo from '@/components/common/AppLogo'
import { Icon } from '@/components/common/Icon'
import { SvgIcon } from '@/components/common/SvgIcon'
import StatusBar from '@/components/common/StatusBar'
import SonglistDetail from '@/screens/SonglistDetail'
import type { PlaylistLoader } from '@/screens/SonglistDetail/MusicList'
import {
  usePlaylistManage,
  useMineListRows,
  PlaylistTabs,
  MineListRowItem,
  PlaylistTools,
  PlatformPlaylistDialogs,
  ROW_STEP,
  type MineListRow,
} from './PlaylistManage'
import {
  usePlatformUserData,
  MY_PAGE_SOURCES,
  type MyPageSource,
  type OnlinePlaylistInfo,
} from './platformUserData'
import { useBottomPlayerSafePadding } from '@/hooks/useBottomPlayerSafePadding'
import PageTopBar from './PageTopBar'
import AnimatedSlideUpPanel, {
  type AnimatedSlideUpPanelType,
} from '@/components/common/AnimatedSlideUpPanel'
import { SheetCard, SheetFrame, SheetRow, useSheetPalette } from '@/components/common/menu/sheetKit'

import { MINE } from '@/theme/sectionMetrics'
import { useHorizontalMode } from '@/utils/hooks'
import { navigations } from '@/navigation'
import commonState from '@/store/common/state'

const getStatusText = (status: PlatformCookieStatus) =>
  ({
    loggedOut: global.i18n.t('cookie_status_logged_out'),
    unchecked: global.i18n.t('cookie_status_unchecked'),
    incomplete: global.i18n.t('cookie_status_incomplete'),
    checking: global.i18n.t('cookie_status_checking'),
    valid: global.i18n.t('cookie_status_valid'),
    expired: global.i18n.t('cookie_status_expired'),
    error: global.i18n.t('cookie_status_error'),
  })[status]
const LOCAL_SUBTITLE = 'Ciallo'

/**
 * Every platform playlist this page can open, keyed by its play-list id
 * (`<source>__<id>`). The overlay that shows them is owned by this page, so this
 * map is the only way the locate opener can rebuild one after it was closed.
 */
type OpenableOnlinePlaylist = OnlinePlaylistInfo & {
  loader?: PlaylistLoader
  isCurrent?: () => boolean
}
const openedOnlineLists = new Map<string, OpenableOnlinePlaylist>()

const onlineListKeyOf = (info: { id: string; source?: string }) => `${info.source}__${info.id}`

/** Keys this page is able to reopen: platform playlists plus the in-memory recommendation lists. */
const isMinePageListKey = (listId: string) =>
  openedOnlineLists.has(listId) || recSongsCache.has(listId) || recPlaylistNames.has(listId)

let loveCountCache: number | null = null

let auditionCountCache: number | null = null

const ROW_ENTER_MAX_STAGGER = 6

const MineRowEnter = memo(({ index, children }: { index: number; children: ReactNode }) => {
  const progress = useSharedValue(0)

  useEffect(() => {
    progress.value = 0
    progress.value = withDelay(
      index < ROW_ENTER_MAX_STAGGER ? index * 60 : 0,
      withTiming(1, { duration: 320, easing: Easing.out(Easing.cubic) })
    )
    return () => {
      cancelAnimation(progress)
    }
  }, [index, progress])

  const enterStyle = useAnimatedStyle(() => ({
    opacity: progress.value,
    transform: [{ translateY: 12 * (1 - progress.value) }, { scale: 0.94 + 0.06 * progress.value }],
  }))

  return <Animated.View style={enterStyle}>{children}</Animated.View>
})

export default memo(
  ({
    onOpenPlaylist,
    onOpenNav,
    onOpenMylist,
    mylistOpen = false,
  }: {
    onOpenPlaylist: (listId: string) => void
    onOpenNav?: (navId: string) => void
    onOpenMylist?: () => void
    mylistOpen?: boolean
  }) => {
    const theme = useTheme()
    const surface = useSurface()
    const isHorizontal = useHorizontalMode()
    const listColumns = isHorizontal ? 2 : 1
    const t = useI18n()
    const statusBarHeight = useStatusbarHeight()
    const allLists = useMyList()
    const playlistCount = Math.max(allLists.length - 2, 0)
    const [loveCount, setLoveCount] = useState(() => loveCountCache ?? 0)
    const [auditionCount, setAuditionCount] = useState(() => auditionCountCache ?? 0)

    const source = useSettingValue('common.myPageSource') as MyPageSource
    const sourceRef = useRef(source)
    sourceRef.current = source
    const localUserName = useSettingValue('my_page.localUserName')
    const localUserAvatar = useSettingValue('my_page.localUserAvatar')
    const avatarPickerRef = useRef<FileSelectType>(null)
    const [renameOpen, setRenameOpen] = useState(false)
    const [renameText, setRenameText] = useState('')
    const openRename = useCallback(() => {
      setRenameText(localUserName || '')
      setRenameOpen(true)
    }, [localUserName])
    const commitRename = useCallback(() => {
      const text = renameText.trim()
      updateSetting({ 'my_page.localUserName': text })
      setRenameOpen(false)
    }, [renameText])
    const pickAvatar = useCallback(() => {
      avatarPickerRef.current?.show(
        { title: '选择头像', filter: ['png', 'jpg', 'jpeg', 'webp'] },
        (path: string) => {
          if (!path) return
          void persistAvatar(path)
            .then((persisted) => {
              updateSetting({ 'my_page.localUserAvatar': persisted })
            })
            .catch((err: any) => {
              log.warn(`[UI][my_page] avatar_persist_failed reason=${err?.message ?? 'unknown'}`)
              toast('设置头像失败，请重新选择', 'long')
            })
        }
      )
    }, [])
    const setSource = useCallback((id: MyPageSource) => {
      if (__DEV__) console.log(`[UI][my_page] switch_user -> ${id}`)
      updateSetting({ 'common.myPageSource': id })
    }, [])
    // Logged from an effect: in the render body this ran on every render of a page that
    // lives inside the pager, and fired an extra copy per switch.
    useEffect(() => {
      if (__DEV__)
        console.log(`[UI][my_page] current_user=${source} (from setting common.myPageSource)`)
    }, [source])
    const [sheetView, setSheetView] = useState<'list' | 'methods' | 'cookie'>('list')
    const [platformSheetOpen, setPlatformSheetOpen] = useState(false)
    const [sheetPlatform, setSheetPlatform] = useState<Exclude<MyPageSource, 'local'> | null>(null)
    const [cookieDraft, setCookieDraft] = useState('')
    const [cookieSaving, setCookieSaving] = useState(false)
    const { palette, s } = useSheetPalette()
    const accountSheetRef = useRef<AnimatedSlideUpPanelType>(null)

    const navActiveId = useNavActiveId()
    const [onlineDetail, setOnlineDetail] = useState<OpenableOnlinePlaylist | null>(null)
    const currentOnlineDetail = onlineDetail?.isCurrent?.() === false ? null : onlineDetail
    const mineActive = isOnlinePlaylistNav(navActiveId) && !currentOnlineDetail && !mylistOpen
    useEffect(() => {
      accountSheetRef.current?.setVisible(false)
    }, [navActiveId])
    const platformData = usePlatformUserData(source)
    const wyCookie = useSettingValue('common.wy_cookie')
    const txCookie = useSettingValue('common.tx_cookie')
    const kgCookie = useSettingValue('common.kg_cookie')
    const day = useRecommendationDay()
    const qqAccountKey = getRecommendationSessionKey('tx')
    const qqDaily = useSyncExternalStore(subscribeQQDailyCandidates, getQQDailyCandidatesSnapshot)
    const qqDailyVisible = !!qqDaily?.playlistIds.length

    useEffect(() => {
      if (source !== 'tx' || !qqAccountKey) return
      void preloadDailyRecommendation('tx').catch(() => {})
    }, [source, qqAccountKey, day])
    const wyAccount = usePlatformAccount('wy', wyCookie)
    const txAccount = usePlatformAccount(
      'tx',
      txCookie,
      mineActive && (source === 'tx' || platformSheetOpen)
    )
    const kgAccount = usePlatformAccount('kg', kgCookie)
    const accountMap: Record<Exclude<MyPageSource, 'local'>, PlatformAccountView> = {
      wy: wyAccount,
      tx: txAccount,
      kg: kgAccount,
    }
    const activeAccount = source === 'local' ? null : accountMap[source]

    const statFav = source === 'local' ? loveCount : platformData.favCount
    const statLists =
      source === 'local'
        ? playlistCount
        : platformData.created.length + platformData.collected.length
    const cardTitle =
      source === 'local'
        ? localUserName || t('my_page_user_name')
        : activeAccount?.profile?.name || t('not_logged_in')
    const cardSubtitle =
      source === 'local'
        ? LOCAL_SUBTITLE
        : activeAccount
          ? getStatusText(activeAccount.status)
          : t('not_logged_in')
    const platformIcon = MY_PAGE_SOURCES.find((item) => item.id === source)?.icon ?? 'artist'

    const handlePlayStatsPress = useCallback(() => {
      navigations.pushPlayStatsScreen(
        commonState.componentIds[commonState.componentIds.length - 1]?.id!
      )
    }, [])

    const selectSource = (id: MyPageSource) => {
      setSource(id)
    }

    const SHEET_AVATAR_SIZE = 26

    const renderSourceAvatar = (id: MyPageSource) => {
      const size = SHEET_AVATAR_SIZE
      if (id === 'local') {
        return (
          <View
            style={[
              styles.sheetAvatar,
              {
                width: size,
                height: size,
                backgroundColor: theme['c-primary-light-700-alpha-500'],
              },
            ]}
          >
            <AppLogo size={Math.round(size * 0.62)} />
          </View>
        )
      }
      const avatar = accountMap[id].profile?.avatar
      if (avatar) {
        return <Image url={avatar} style={{ width: size, height: size, borderRadius: size / 2 }} />
      }
      const icon = MY_PAGE_SOURCES.find((item) => item.id === id)?.icon ?? 'artist'
      return (
        <View
          style={[
            styles.sheetAvatar,
            { width: size, height: size, backgroundColor: theme['c-primary-light-700-alpha-500'] },
          ]}
        >
          <SvgIcon name={icon} size={18} color={theme['c-primary-font-active']} />
        </View>
      )
    }
    const loginTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
    const refreshTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
    useEffect(() => {
      return () => {
        if (loginTimerRef.current) clearTimeout(loginTimerRef.current)
        if (refreshTimerRef.current) clearTimeout(refreshTimerRef.current)
        loginTimerRef.current = null
        refreshTimerRef.current = null
      }
    }, [])

    const openPlatformSheet = () => {
      setSheetView('list')
      setSheetPlatform(null)
      setPlatformSheetOpen(true)
      accountSheetRef.current?.setVisible(true)
    }
    const closePlatformSheet = () => {
      accountSheetRef.current?.setVisible(false)
    }
    const openPlatformMethods = (id: Exclude<MyPageSource, 'local'>) => {
      setSheetPlatform(id)
      setSheetView('methods')
    }
    const startPlatformLogin = (kind: 'phone' | 'web') => {
      const id = sheetPlatform
      if (!id) return
      const event =
        kind === 'phone'
          ? id === 'tx'
            ? 'showTxPhoneLogin'
            : 'showKgWebLogin'
          : id === 'wy'
            ? 'showWebLogin'
            : id === 'tx'
              ? 'showTxWebLogin'
              : 'showKgWebLogin'
      if (loginTimerRef.current) clearTimeout(loginTimerRef.current)
      loginTimerRef.current = setTimeout(() => {
        loginTimerRef.current = null
        ;(global.app_event as any).emit(event)
      }, 120)
    }
    const openCookieEditor = () => {
      const id = sheetPlatform
      if (!id) return
      cancelManualCookieReplacement(id)
      setCookieDraft(id === 'wy' ? wyCookie : id === 'kg' ? kgCookie : txCookie)
      setSheetView('cookie')
    }
    const handlePlatformLogout = async () => {
      const id = sheetPlatform
      if (!id) return
      try {
        const result = await clearManualPlatformCookie(
          id,
          id === 'wy' ? enqueueWyCookieNativeSync : undefined
        )
        if (result === 'saved') toast(t('logout_success'))
        else if (result !== 'stale') toast(t('logout_failed'))
      } catch {
        toast(t('logout_failed'))
      }
    }
    const handleSaveCookie = async () => {
      const id = sheetPlatform
      if (!id || cookieSaving) return
      setCookieSaving(true)
      try {
        const result = await saveManualPlatformCookie(
          id,
          cookieDraft,
          id === 'wy' ? enqueueWyCookieNativeSync : undefined
        )
        if (result === 'saved') toast(t('cookie_saved'))
        else if (result === 'invalid') toast(t('cookie_invalid'))
        else toast(t('cookie_validate_unavailable'))
      } catch {
        toast(t('cookie_validate_unavailable'))
      } finally {
        setCookieSaving(false)
      }
    }

    useEffect(() => {
      let mounted = true
      const refresh = () => {
        void getListMusics(LIST_IDS.LOVE).then((musics) => {
          if (!mounted) return
          const count = musics.length
          if (loveCountCache !== count) {
            loveCountCache = count
            setLoveCount(count)
          }
        })
        void getListMusics(LIST_IDS.DEFAULT).then((musics) => {
          if (!mounted) return
          const count = musics.length
          if (auditionCountCache !== count) {
            auditionCountCache = count
            setAuditionCount(count)
          }
        })
      }
      refresh()
      global.app_event.on('myListMusicUpdate', refresh)
      return () => {
        mounted = false
        global.app_event.off('myListMusicUpdate', refresh)
      }
    }, [])

    const favRow = source === 'local' ? null : platformData.favorites
    const favCardSongs = source === 'local' ? loveCount : (favRow?.songCount ?? 0)
    const favCardLists =
      source === 'local'
        ? playlistCount
        : platformData.created.length + platformData.collected.length
    const openFavCard = () => {
      if (source === 'local') onOpenPlaylist(LIST_IDS.LOVE)
      else if (favRow) openOnlinePlaylist(favRow.info)
    }

    const openAuditionList = () => {
      onOpenPlaylist(LIST_IDS.DEFAULT)
    }

    const openOnlinePlaylist = useCallback((info: OpenableOnlinePlaylist) => {
      if (info.isCurrent?.() === false) return
      openedOnlineLists.set(onlineListKeyOf(info), info)
      setOnlineDetail(info)
    }, [])
    const closeOnlineDetail = () => {
      setOnlineDetail(null)
    }
    const accountVersion = useOnDemandPlatformPlaylists(source, {
      active: mineActive,
      refreshDirectory: true,
    })
    useEffect(() => {
      if (!mineActive || source === 'local') return
      let hostId = commonState.componentIds.find(({ name }) => name === COMPONENT_IDS.home)?.id
      const account = capturePlaylistAccount(source)
      if (!account.cookie) return
      const directory = createPlaylistDirectoryRefresh(
        !!hostId && commonState.componentIds[commonState.componentIds.length - 1]?.id === hostId,
        async () => {
          if (!commitPlaylistWrite(account)) return
          try {
            await refreshPlatformPlaylists(source, account, false, true)
          } catch (error) {
            log.warn(
              'LIBRARY playlist_refresh_failed platform=' + source + ' reason=' + String(error)
            )
          }
        }
      )
      const onWrite = (platform: PlaylistTrackChanges['source'], version: number) => {
        if (
          platform === source &&
          version === account.version &&
          isCurrentPlaylistAccount(account)
        ) {
          directory.markChanged()
        }
      }
      // On cold mount, Home can register its native ID after this child effect.
      const onComponentIdsUpdated = () => {
        const ids = commonState.componentIds
        hostId = ids.find(({ name }) => name === COMPONENT_IDS.home)?.id
        if (!hostId) return
        global.state_event.off('componentIdsUpdated', onComponentIdsUpdated)
        directory.setVisible(ids[ids.length - 1]?.id === hostId)
      }
      if (!hostId) global.state_event.on('componentIdsUpdated', onComponentIdsUpdated)
      const navigation = Navigation.events().registerComponentDidAppearListener(
        ({ componentId }) => {
          directory.setVisible(componentId === hostId)
        }
      )
      global.app_event.on('playlist_tracks_committed', onWrite)
      return () => {
        directory.dispose()
        global.state_event.off('componentIdsUpdated', onComponentIdsUpdated)
        navigation.remove()
        global.app_event.off('playlist_tracks_committed', onWrite)
      }
    }, [source, accountVersion, mineActive])
    useEffect(() => {
      if (onlineDetail && !currentOnlineDetail) setOnlineDetail(null)
    }, [onlineDetail, currentOnlineDetail])

    useEffect(() => {
      const rows = [platformData.favorites, ...platformData.created, ...platformData.collected]
      for (const row of rows) {
        if (row) openedOnlineLists.set(onlineListKeyOf(row.info), row.info)
      }
    }, [platformData])

    /*
      Platform playlists and the recommendation cards are rendered by an overlay owned by
      this page, so once it is closed nothing answers a long-press for them and the song
      falls back to the audition list. Registering them as openable restores the jump.
    */
    useEffect(() => {
      const open = (listId: string) => {
        const info = openedOnlineLists.get(listId)
        if (info?.isCurrent?.() === false) {
          openedOnlineLists.delete(listId)
          return false
        }
        const isRecList = recSongsCache.has(listId) || recPlaylistNames.has(listId)
        if (!info && !isRecList) return false
        if (!isOnlinePlaylistNav(getActiveNavId())) setNavActiveId('nav_my_playlist')
        if (info) {
          logLocateInfo(`mine_page_opener: open_online_playlist key=${listId}`)
          openOnlinePlaylist(info)
          return true
        }
        logLocateInfo(`mine_page_opener: open_rec_list key=${listId}`)
        onOpenPlaylist(listId)
        return true
      }
      return registerListOpener(isMinePageListKey, open)
    }, [onOpenPlaylist, openOnlinePlaylist])

    const manage = usePlaylistManage({
      source,
      platformData,
      onOpenPlaylist,
      onOpenOnlinePlaylist: openOnlinePlaylist,
    })

    const { rows: listData, refresh: refreshCurrentTab } = useMineListRows(manage)

    const [refreshing, setRefreshing] = useState(false)
    const refreshTask = useRef<Promise<unknown> | null>(null)
    useEffect(() => {
      refreshTask.current = null
      if (refreshTimerRef.current) clearTimeout(refreshTimerRef.current)
      refreshTimerRef.current = null
      setRefreshing(false)
    }, [source, accountVersion])
    const handleRefresh = useCallback(() => {
      if (refreshTask.current) return
      setRefreshing(true)
      const startedAt = Date.now()
      /*
        Pull-to-refresh also re-checks the current platform account. The status used to
        be checked only on launch, on platform switch and after login, so a stale
        session kept showing "valid" until the app was restarted.
      */
      console.log(`[ACCOUNT] refresh_trigger platform=${source} (pull-to-refresh)`)
      const task = Promise.all([
        source === 'local' ? Promise.resolve() : checkPlatformAccount(source),
        source === 'local' ? Promise.resolve() : refreshPlatformLibrary(source),
        getListMusics(LIST_IDS.LOVE).then((musics) => {
          const count = musics.length
          if (loveCountCache !== count) {
            loveCountCache = count
            setLoveCount(count)
          }
        }),
        getListMusics(LIST_IDS.DEFAULT).then((musics) => {
          const count = musics.length
          if (auditionCountCache !== count) {
            auditionCountCache = count
            setAuditionCount(count)
          }
        }),
      ])
        .catch((err: unknown) => {
          log.warn(
            `MINE refresh_failed platform=${source} reason=${err instanceof Error ? err.message : String(err)}`
          )
        })
        .finally(() => {
          if (refreshTask.current !== task) return
          const remain = Math.max(0, 600 - (Date.now() - startedAt))
          if (refreshTimerRef.current) clearTimeout(refreshTimerRef.current)
          refreshTimerRef.current = setTimeout(() => {
            refreshTimerRef.current = null
            refreshTask.current = null
            setRefreshing(false)
          }, remain)
        })
      refreshTask.current = task
      refreshCurrentTab()
      // keep `source` in the deps: otherwise refresh after a switch checks the old one
    }, [refreshCurrentTab, source])

    const keyExtractor = useCallback((item: MineListRow) => item.key, [])

    const dragAnimsRef = useRef(new Map<string, RNAnimated.Value>())
    const animOf = useCallback((key: string) => {
      let v = dragAnimsRef.current.get(key)
      if (!v) {
        v = new RNAnimated.Value(0)
        dragAnimsRef.current.set(key, v)
      }
      return v
    }, [])
    const [dragKey, setDragKey] = useState<string | null>(null)
    const dragFromRef = useRef<number | null>(null)
    const dragToRef = useRef<number | null>(null)
    const dragIndexRef = useRef<number | null>(null)
    const renderCell = useCallback(
      ({ children, style, index, ...rest }: any) => (
        <View
          style={[
            style,
            index === dragIndexRef.current ? { zIndex: 99, overflow: 'visible' } : null,
          ]}
          {...rest}
        >
          {children}
        </View>
      ),
      []
    )
    const listDataRef = useRef<MineListRow[]>([])
    listDataRef.current = listData

    const resetDragAnims = useCallback(() => {
      listDataRef.current.forEach((row) => {
        const anim = dragAnimsRef.current.get(row.key)
        if (anim) anim.setValue(0)
      })
    }, [])

    const handleDragStart = useCallback((index: number) => {
      const row = listDataRef.current[index]
      if (!row) return
      dragFromRef.current = index
      dragToRef.current = index
      dragIndexRef.current = index
      setDragKey(row.key)
      dragAnimsRef.current.get(row.key)?.stopAnimation()
    }, [])

    const handleDragMove = useCallback((dy: number) => {
      const from = dragFromRef.current
      if (from == null) return
      const rows = listDataRef.current
      const source = rows[from]
      if (!source) return
      dragAnimsRef.current.get(source.key)?.setValue(dy)

      const to = Math.max(0, Math.min(rows.length - 1, from + Math.round(dy / ROW_STEP)))
      if (to === dragToRef.current) return
      dragToRef.current = to
      rows.forEach((row, i) => {
        if (i === from) return
        const anim = dragAnimsRef.current.get(row.key)
        if (!anim) return
        let target = 0
        if (from < to && i > from && i <= to) target = -ROW_STEP
        else if (from > to && i >= to && i < from) target = ROW_STEP
        RNAnimated.spring(anim, {
          toValue: target,
          useNativeDriver: true,
          friction: 9,
          tension: 70,
        }).start()
      })
    }, [])

    const handleDragEnd = useCallback(() => {
      const from = dragFromRef.current
      const to = dragToRef.current
      dragFromRef.current = null
      dragToRef.current = null
      dragIndexRef.current = null
      setDragKey(null)
      resetDragAnims()
      if (from == null || to == null || from === to) return
      const moved = listDataRef.current[from]
      const target = listDataRef.current[to]
      if (moved?.kind !== 'playlist' || target?.kind !== 'playlist') return
      const fromUser = moved.row.userIndex
      const toUser = target.row.userIndex
      const position = fromUser < toUser ? toUser - 1 : toUser
      void updateUserListPosition(position, [moved.row.id]).then(() => {
        refreshCurrentTab()
      })
    }, [resetDragAnims, refreshCurrentTab])

    const handleDragCancel = useCallback(() => {
      dragFromRef.current = null
      dragToRef.current = null
      dragIndexRef.current = null
      setDragKey(null)
      resetDragAnims()
    }, [resetDragAnims])

    const renderPlaylistRow = useCallback<ListRenderItem<MineListRow>>(
      ({ item, index }) => {
        const content = (
          <MineListRowItem
            row={item}
            onOpenPlaylist={onOpenPlaylist}
            onOpenOnlinePlaylist={manage.onOpenOnlinePlaylist}
            platformTitle={manage.platformTitle}
            onShowMenu={manage.handleShowMenu}
            rowIndex={listColumns === 1 && item.kind === 'playlist' ? index : undefined}
            dragSource={dragKey === item.key}
            translateY={animOf(item.key)}
            onDragStart={
              listColumns === 1 &&
              item.kind === 'playlist' &&
              (manage.tab === 'created' || manage.tab === 'collected')
                ? handleDragStart
                : undefined
            }
            onDragMove={handleDragMove}
            onDragEnd={handleDragEnd}
            onDragCancel={handleDragCancel}
          />
        )
        const animated = <MineRowEnter index={index}>{content}</MineRowEnter>
        return listColumns > 1 ? <View style={styles.listCell}>{animated}</View> : animated
      },
      [
        listColumns,
        onOpenPlaylist,
        manage.onOpenOnlinePlaylist,
        manage.platformTitle,
        manage.handleShowMenu,
        manage.tab,
        dragKey,
        animOf,
        handleDragStart,
        handleDragMove,
        handleDragEnd,
        handleDragCancel,
      ]
    )

    const listFooter = <PlaylistTools toolsRef={manage.toolsRef} onJumpToList={onOpenMylist} />

    const openOnlineRec = useCallback(
      async (kind: 'daily' | 'cloud' | 'guess') => {
        if (source === 'local') return
        if (kind === 'cloud' && source !== 'wy') return
        const name =
          kind === 'cloud'
            ? t('wy_cloud_drive')
            : kind === 'guess'
              ? t('my_page_card_guess')
              : t('my_page_card_daily')
        const listId = `rec_${source}_${kind}`
        try {
          if (kind === 'guess' && source === 'tx') {
            const result: any = await txApi.dailyRec.getGuessRecommend()
            const guessSongs: LX.Music.MusicInfoOnline[] = result?.list ?? []
            if (!guessSongs.length) {
              toast(t('no_content_available'))
              return
            }
            await startRecommendStream('guess', name, guessSongs)
            return
          }
          let songs: any[] = []
          if (kind === 'cloud') {
            songs = await wyApi.extended.getCloudMusicList()
          } else {
            const account = getRecommendationSessionKey(source)
            const day = getRecommendationDayKey()
            const isSameDailySession = () =>
              account === getRecommendationSessionKey(source) && day === getRecommendationDayKey()
            const result = await getDailyRecommendation(source)
            if (sourceRef.current !== source || !isSameDailySession()) return
            if (source === 'tx' && result.id && result.detail) {
              const id = result.id
              const isCurrent = () =>
                isSameDailySession() && !!getQQDailyCandidatesSnapshot()?.playlistIds.includes(id)
              const loadDetail = async () => {
                if (isCurrent()) {
                  const daily = await getDailyRecommendation('tx')
                  if (isCurrent() && daily.id === id && daily.detail) return daily.detail
                }
                throw new Error(t('no_content_available'))
              }
              const loader: PlaylistLoader = {
                getPage: async (page) => {
                  const detail = await loadDetail()
                  const start = (page - 1) * detail.limit
                  return { ...detail, page, list: detail.list.slice(start, start + detail.limit) }
                },
                getAll: async () => (await loadDetail()).list,
              }
              openOnlinePlaylist({
                id,
                source,
                name,
                author: result.detail.info.author ?? '',
                img: result.detail.info.img ?? '',
                play_count: result.detail.info.play_count ?? '',
                desc: result.detail.info.desc ?? '',
                loader,
                isCurrent,
              })
              return
            }
            songs = result.songs
          }
          if (kind === 'guess') {
            if (!songs.length) {
              toast(t('no_content_available'))
              return
            }
            await playOnlineList(listId, songs as LX.Music.MusicInfoOnline[], 0)
            return
          }
          const id = await saveSongsAsPlaylist(listId, name, songs)
          if (id) onOpenPlaylist(id)
          else toast(t('no_content_available'))
        } catch (err: any) {
          toast(t('load_failed_colon', { message: err?.message ?? err }))
        }
      },
      [onOpenPlaylist, openOnlinePlaylist, source]
    )

    const { width: windowWidth, height: windowHeight } = useWindowDimensions()
    const accountSheetHeight = Math.round(windowHeight * (sheetView === 'cookie' ? 0.56 : 0.42))
    const onlineCardWidth = Math.round(
      (windowWidth - MINE.pagePaddingH * 2) * MINE.quickCard.widthRatio
    )
    const dailySubtitle = t('my_page_card_daily_sub', {
      date: t('my_page_date_md', {
        month: new Date().getMonth() + 1,
        day: new Date().getDate(),
      }),
    })

    const renderQuickCard = ({
      title,
      subtitle,
      onPress,
      fixedWidth,
    }: {
      title: string
      subtitle: string
      onPress: () => void
      fixedWidth?: number
    }) => (
      <TouchableOpacity
        key={title}
        style={[
          fixedWidth == null ? styles.musicCard : styles.musicCardH,
          fixedWidth == null ? null : { width: fixedWidth },
          {
            backgroundColor: surface.surface,
            borderColor: surface.border,
            borderWidth: StyleSheet.hairlineWidth,
          },
        ]}
        activeOpacity={0.7}
        onPress={onPress}
      >
        <Text size={MINE.quickCard.titleFont} color={theme['c-font']} numberOfLines={1}>
          {title}
        </Text>
        <Text
          size={MINE.quickCard.subFont}
          color={theme['c-font-label']}
          style={styles.cardSub}
          numberOfLines={1}
        >
          {subtitle}
        </Text>
        <View style={styles.cardFooterRow}>
          <View style={styles.cardFooterSpacer} />
          <View
            style={[styles.cardFooter, { backgroundColor: theme['c-primary-light-700-alpha-500'] }]}
          >
            <Icon name="chevron-right" size={MINE.quickCard.iconInner} color={theme['c-font']} />
          </View>
        </View>
      </TouchableOpacity>
    )

    const bottomPadding = useBottomPlayerSafePadding()

    return (
      <>
        <StatusBar />
        <PageTopBar
          title={t('bottom_nav_mine')}
          right={
            <TouchableOpacity
              style={styles.titleAction}
              activeOpacity={0.6}
              accessibilityRole="button"
              accessibilityLabel={t('nav_play_stats')}
              onPress={handlePlayStatsPress}
            >
              <SvgIcon name="analytics-trend" size={22} color={theme['c-font']} />
            </TouchableOpacity>
          }
        />
        <FlatList
          key={isHorizontal ? 'mine-rows-h2' : 'mine-rows-v1'}
          numColumns={listColumns}
          columnWrapperStyle={isHorizontal ? styles.columnWrapper : undefined}
          style={styles.container}
          data={listData}
          renderItem={renderPlaylistRow}
          keyExtractor={keyExtractor}
          CellRendererComponent={renderCell}
          initialNumToRender={8}
          maxToRenderPerBatch={8}
          windowSize={5}
          scrollEventThrottle={16}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={handleRefresh}
              tintColor={theme['c-font']}
              colors={[theme['c-primary']]}
            />
          }
          ListHeaderComponent={
            <EnterAnimProvider>
              <EnterBlock>
                <View
                  style={[
                    styles.userCard,
                    {
                      backgroundColor: surface.surface,
                      borderColor: surface.border,
                      borderWidth: StyleSheet.hairlineWidth,
                    },
                  ]}
                >
                  <TouchableOpacity
                    style={styles.userCardMain}
                    activeOpacity={0.8}
                    onPress={() => openPlatformSheet()}
                    accessibilityRole="button"
                  >
                    {source === 'local' ? (
                      <TouchableOpacity activeOpacity={0.8} onPress={pickAvatar}>
                        {localUserAvatar ? (
                          <Image url={localUserAvatar} style={styles.avatar} />
                        ) : (
                          <View
                            style={[
                              styles.avatar,
                              { backgroundColor: theme['c-primary-light-700-alpha-500'] },
                            ]}
                          >
                            <AppLogo size={Math.round(MINE.accountCard.avatar * 0.66)} />
                          </View>
                        )}
                      </TouchableOpacity>
                    ) : activeAccount?.profile?.avatar ? (
                      <Image url={activeAccount.profile.avatar} style={styles.platformAvatar} />
                    ) : (
                      <View
                        style={[
                          styles.avatar,
                          { backgroundColor: theme['c-primary-light-700-alpha-500'] },
                        ]}
                      >
                        <SvgIcon
                          name={platformIcon}
                          size={26}
                          color={theme['c-primary-font-active']}
                        />
                      </View>
                    )}
                    <View style={styles.userMeta}>
                      <TouchableOpacity
                        activeOpacity={source === 'local' ? 0.7 : 1}
                        disabled={source !== 'local'}
                        onPress={openRename}
                      >
                        <Text
                          size={MINE.accountFont.name}
                          color={theme['c-font']}
                          numberOfLines={1}
                        >
                          {cardTitle}
                        </Text>
                      </TouchableOpacity>
                      <Text
                        size={MINE.accountFont.status}
                        color={theme['c-font-label']}
                        numberOfLines={1}
                      >
                        {cardSubtitle}
                      </Text>
                      <Text
                        size={MINE.accountFont.stat}
                        color={theme['c-font-label']}
                        numberOfLines={1}
                      >
                        {t('my_page_stat_love', { num: statFav })} /{' '}
                        {t('my_page_stat_playlists', { num: statLists })}
                      </Text>
                    </View>
                  </TouchableOpacity>
                </View>
              </EnterBlock>

              <EnterBlock>
                <Text
                  size={MINE.sectionTitle.font}
                  color={theme['c-font-label']}
                  style={styles.sectionTitle}
                >
                  {t('my_page_section_music')}
                </Text>
              </EnterBlock>

              <EnterBlock>
                {source === 'local' ? (
                  <View style={styles.cardsRow}>
                    {renderQuickCard({
                      title: t('list_name_default'),
                      subtitle: t('my_page_count_songs', { num: auditionCount }),
                      onPress: openAuditionList,
                    })}
                    {renderQuickCard({
                      title: t('list_name_love'),
                      subtitle: `${t('my_page_count_songs', { num: favCardSongs })} · ${t(
                        'my_page_count_lists',
                        {
                          num: favCardLists,
                        }
                      )}`,
                      onPress: openFavCard,
                    })}
                  </View>
                ) : source === 'tx' || source === 'kg' ? (
                  /*
                    Platforms with only two cards (QQ: daily recommendation / my favorites;
                    kugou: the same two). 2026-11-06 user request:
                      · QQ drops "guess you like" (it used to have three cards);
                      · kugou has only two cards but their width was still computed for
                        three (`onlineCardWidth`), so they looked too narrow.
                    Both now use the exact same `cardsRow` as the local user (flex split):
                    size, gap and radius match the local cards and no longer depend on
                    `onlineCardWidth`.
                  */
                  <View style={styles.cardsRow}>
                    {source !== 'tx' || qqDailyVisible
                      ? renderQuickCard({
                          title: t('my_page_card_daily'),
                          subtitle: dailySubtitle,
                          onPress: () => openOnlineRec('daily'),
                        })
                      : null}
                    {renderQuickCard({
                      title: t('list_name_love'),
                      subtitle: t('my_page_count_songs', { num: favCardSongs }),
                      onPress: openFavCard,
                    })}
                  </View>
                ) : (
                  <ScrollView
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    contentContainerStyle={styles.cardsRowScroll}
                  >
                    {renderQuickCard({
                      title: t('my_page_card_daily'),
                      subtitle: dailySubtitle,
                      onPress: () => openOnlineRec('daily'),
                      fixedWidth: onlineCardWidth,
                    })}
                    {renderQuickCard({
                      title: t('list_name_love'),
                      subtitle: t('my_page_count_songs', { num: favCardSongs }),
                      onPress: openFavCard,
                      fixedWidth: onlineCardWidth,
                    })}
                    {source === 'wy'
                      ? renderQuickCard({
                          title: t('my_page_card_cloud'),
                          subtitle: t('my_page_card_cloud_sub'),
                          onPress: () => openOnlineRec('cloud'),
                          fixedWidth: onlineCardWidth,
                        })
                      : null}
                  </ScrollView>
                )}
              </EnterBlock>

              <EnterBlock>
                <PlaylistTabs state={manage} onOpenMylist={onOpenMylist} />
              </EnterBlock>
            </EnterAnimProvider>
          }
          contentContainerStyle={[styles.content, { paddingBottom: bottomPadding }]}
          showsVerticalScrollIndicator={false}
        />
        {/*
          These menu tools used to live in ListFooterComponent. The footer is not
          mounted on the first frame, so toolsRef.current was null and the first tap on
          a playlist's "more" did nothing until a tab switch forced a re-render.
          Keeping them outside the list mounts them as soon as the page opens.
        */}
        {listFooter}
        <AnimatedSlideUpPanel
          ref={accountSheetRef}
          onHide={() => setPlatformSheetOpen(false)}
          inline
          keyboardAware
          backdropColor="rgba(0,0,0,0.5)"
          height={accountSheetHeight}
        >
          <SheetFrame
            title={
              sheetView === 'list'
                ? t('login_account_title')
                : sheetView === 'cookie'
                  ? t('cookie_label')
                  : (MY_PAGE_SOURCES.find((item) => item.id === sheetPlatform)?.title ?? '')
            }
            onDragClose={closePlatformSheet}
            fill
          >
            <ScrollView
              bounces={false}
              showsVerticalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
              style={{ flex: 1 }}
              contentContainerStyle={{ paddingBottom: 4 }}
            >
              {sheetView === 'list'
                ? MY_PAGE_SOURCES.map((item) => {
                    const isLocal = item.id === 'local'
                    const account = isLocal
                      ? null
                      : accountMap[item.id as Exclude<MyPageSource, 'local'>]
                    const loggedIn =
                      isLocal ||
                      account?.status === 'valid' ||
                      account?.status === 'unchecked' ||
                      account?.status === 'checking'
                    return (
                      <View key={item.id} style={styles.sheetRowWrap}>
                        <SheetCard>
                          <SheetRow
                            label={isLocal ? t('my_page_user_name') : item.title}
                            icon={renderSourceAvatar(item.id)}
                            onPress={() => {
                              setSource(item.id)
                              closePlatformSheet()
                            }}
                            trailing={
                              isLocal ? null : (
                                <Pressable
                                  style={[
                                    styles.accountLoginBtn,
                                    {
                                      backgroundColor: loggedIn ? palette.sheet : palette.accent,
                                    },
                                  ]}
                                  onPress={() =>
                                    openPlatformMethods(item.id as Exclude<MyPageSource, 'local'>)
                                  }
                                >
                                  <Text
                                    size={12.5}
                                    color={loggedIn ? palette.fg3 : palette.accentFg}
                                    style={loggedIn ? undefined : styles.accountLoginText}
                                  >
                                    {loggedIn ? '已登录' : '登录'}
                                  </Text>
                                </Pressable>
                              )
                            }
                          />
                        </SheetCard>
                      </View>
                    )
                  })
                : null}
              {sheetView === 'methods' && sheetPlatform ? (
                <>
                  <View style={styles.sheetRowWrap}>
                    <SheetCard>
                      <SheetRow label={t('back')} onPress={() => setSheetView('list')} />
                    </SheetCard>
                  </View>
                  <View style={styles.sheetRowWrap}>
                    <SheetCard>
                      <SheetRow
                        label={
                          sheetPlatform === 'wy' ? t('login_web_method') : t('login_phone_method')
                        }
                        onPress={() =>
                          startPlatformLogin(sheetPlatform === 'wy' ? 'web' : 'phone')
                        }
                      />
                    </SheetCard>
                  </View>
                  <View style={styles.sheetRowWrap}>
                    <SheetCard>
                      <SheetRow label={t('cookie_label')} onPress={openCookieEditor} />
                    </SheetCard>
                  </View>
                  <View style={styles.sheetRowWrap}>
                    <SheetCard>
                      <SheetRow label={t('logout')} onPress={() => { void handlePlatformLogout() }} />
                    </SheetCard>
                  </View>
                </>
              ) : null}
              {sheetView === 'cookie' && sheetPlatform ? (
                <>
                  <View style={styles.sheetRowWrap}>
                    <SheetCard>
                      <SheetRow label={t('back')} onPress={() => setSheetView('methods')} />
                    </SheetCard>
                  </View>
                  <View
                    style={[
                      styles.cookieEditor,
                      {
                        backgroundColor: palette.card,
                        height: Math.max(160, accountSheetHeight - 235),
                        marginHorizontal: s(12),
                      },
                    ]}
                  >
                      <InputItem
                        key={sheetPlatform}
                        compact
                        label={t('cookie_label')}
                        value={cookieDraft}
                        onValueChange={setCookieDraft}
                        onEdited={() => cancelManualCookieReplacement(sheetPlatform)}
                        onChanged={(text, restore) => {
                          setCookieDraft(text)
                          restore(text)
                        }}
                        placeholder={t('cookie_label')}
                        placeholderTextColor={palette.fg3}
                        multiline
                        textAlignVertical="top"
                        autoCorrect={false}
                        autoCapitalize="none"
                        style={[
                          styles.cookieInput,
                          {
                            backgroundColor: palette.card,
                            borderWidth: 0,
                            color: palette.fg,
                            flex: 0,
                            height: Math.max(120, accountSheetHeight - 290),
                            maxWidth: '100%',
                          },
                        ]}
                      />
                  </View>
                  <View style={styles.sheetRowWrap}>
                    <SheetCard>
                      <SheetRow
                        label={t('save')}
                        disabled={cookieSaving}
                        onPress={() => { void handleSaveCookie() }}
                      />
                    </SheetCard>
                  </View>
                </>
              ) : null}
            </ScrollView>
          </SheetFrame>
        </AnimatedSlideUpPanel>
        <PlatformPlaylistDialogs state={manage} />

        <FileSelect ref={avatarPickerRef} />

        <Modal
          transparent
          visible={renameOpen}
          animationType="fade"
          onRequestClose={() => setRenameOpen(false)}
        >
          <TouchableOpacity
            style={styles.sheetBackdrop}
            activeOpacity={1}
            onPress={() => setRenameOpen(false)}
          >
            <TouchableOpacity
              activeOpacity={1}
              onPress={() => {}}
              style={[
                styles.sheetPanel,
                {
                  backgroundColor: theme['c-music-bar'] || theme['c-page-base'],
                  borderColor: theme['c-surface-border'],
                },
              ]}
            >
              <Text size={16} color={theme['c-font']} style={styles.renameTitle}>
                修改名称
              </Text>
              <Input
                value={renameText}
                onChangeText={setRenameText}
                placeholder={t('my_page_user_name')}
                autoFocus
                maxLength={20}
                style={[
                  styles.renameInput,
                  { backgroundColor: theme['c-primary-input-background'] },
                ]}
              />
              <View style={styles.sheetConfigActions}>
                <TouchableOpacity
                  style={[styles.configBtn, { borderColor: theme['c-surface-border'] }]}
                  activeOpacity={0.7}
                  onPress={() => setRenameOpen(false)}
                >
                  <Text size={13} color={theme['c-font']}>
                    {t('cancel')}
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[
                    styles.configBtn,
                    { backgroundColor: theme['c-primary'], borderColor: theme['c-primary'] },
                  ]}
                  activeOpacity={0.7}
                  onPress={commitRename}
                >
                  <Text size={13} color={theme['c-on-primary']}>
                    {t('confirm')}
                  </Text>
                </TouchableOpacity>
              </View>
            </TouchableOpacity>
          </TouchableOpacity>
        </Modal>

        {currentOnlineDetail && (
          <SlideInFromRight onClosed={closeOnlineDetail}>
            {(close) => (
              <SonglistDetail
                info={currentOnlineDetail}
                loader={currentOnlineDetail.loader}
                onBack={close}
                initialScrollToInfo={null}
                showSubscribe
                collectedView
              />
            )}
          </SlideInFromRight>
        )}
      </>
    )
  }
)

const styles = createStyle({
  container: {
    flex: 1,
    paddingHorizontal: MINE.pagePaddingH,
  },
  content: {},
  listCell: {
    width: '49%',
  },
  columnWrapper: {
    justifyContent: 'space-between',
  },
  titleAction: {
    padding: 6,
  },
  detailOverlay: {
    zIndex: 10,
  },
  userCard: {
    marginTop: 6,
    paddingHorizontal: MINE.accountCard.paddingH,
    paddingVertical: MINE.accountCard.paddingV,
    borderRadius: MINE.accountCard.radius,
    borderWidth: StyleSheet.hairlineWidth,
  },
  sheetBackdrop: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 24,
    backgroundColor: 'transparent',
  },

  accountLoginBtn: {
    height: 30,
    paddingHorizontal: 14,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
  },
  accountLoginText: {
    fontWeight: '600',
  },
  sheetRowWrap: {
    marginBottom: 8,
  },
  cookieEditor: {
    borderRadius: 14,
    overflow: 'hidden',
  },
  cookieInput: {
    flex: 1,
    padding: 12,
    fontSize: 11.5,
    fontFamily: 'monospace',
  },
  sheetPanel: {
    width: '100%',
    maxWidth: 360,
    borderRadius: 16,
    borderWidth: 1,
    paddingHorizontal: 16,
    paddingVertical: 10,
  },
  configToggle: {
    minWidth: 40,
    height: 28,
    paddingHorizontal: 10,
    borderRadius: 14,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 4,
  },
  sheetConfig: {
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: 10,
    paddingBottom: 12,
    paddingRight: 12,
  },
  sheetConfigActions: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 12,
  },
  configBtn: {
    flex: 1,
    height: 40,
    borderRadius: 20,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
  },
  userCardMain: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  renameTitle: {
    marginBottom: 12,
  },
  renameInput: {
    height: 40,
    borderRadius: 8,
    paddingHorizontal: 10,
  },
  switchOption: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 52,
  },
  switchAvatarBtn: {
    width: 48,
    alignItems: 'flex-start',
    justifyContent: 'center',
  },
  loginBtn: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
    marginRight: 8,
  },
  sheetAvatar: {
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 999,
  },
  switchOptionMeta: {
    flex: 1,
    minWidth: 0,
  },
  switchOptionBold: {
    fontWeight: '600',
  },
  avatar: {
    width: MINE.accountCard.avatar,
    height: MINE.accountCard.avatar,
    borderRadius: MINE.accountCard.avatar / 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  platformAvatar: {
    width: MINE.accountCard.avatar,
    height: MINE.accountCard.avatar,
    borderRadius: MINE.accountCard.avatar / 2,
  },
  userMeta: {
    marginLeft: MINE.accountCard.avatarGap,
    gap: 4,
  },
  sectionTitle: {
    marginTop: MINE.blockGap,
    marginBottom: MINE.blockGap,
    paddingHorizontal: MINE.sectionTitle.paddingH,
    paddingVertical: MINE.sectionTitle.paddingV,
  },
  cardsRow: {
    flexDirection: 'row',
    gap: MINE.blockGap,
  },
  musicCard: {
    flex: 1,
    padding: MINE.quickCard.padding,
    borderRadius: MINE.quickCard.radius,
    minHeight: 100,
    borderWidth: StyleSheet.hairlineWidth,
  },
  musicCardH: {
    padding: MINE.quickCard.padding,
    borderRadius: MINE.quickCard.radius,
    minHeight: 100,
    borderWidth: StyleSheet.hairlineWidth,
  },
  cardsRowScroll: {
    flexDirection: 'row',
    gap: MINE.blockGap,
    paddingRight: MINE.blockGap,
  },
  cardSub: {
    marginTop: 6,
  },
  cardFooter: {
    marginTop: 'auto',
    width: MINE.quickCard.iconBtn,
    height: MINE.quickCard.iconBtn,
    borderRadius: MINE.quickCard.iconBtn / 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cardFooterRow: {
    marginTop: 'auto',
    flexDirection: 'row',
    alignItems: 'center',
  },
  cardFooterSpacer: {
    flex: 1,
  },
})
