import { memo, useCallback, useMemo, useState, useEffect, useRef } from 'react'
import {
  StyleSheet,
  View,
  TouchableOpacity,
  FlatList,
  ActivityIndicator,
  RefreshControl,
  Modal,
  Animated,
  Easing,
  PanResponder,
  BackHandler,
  type GestureResponderEvent,
  type PanResponderGestureState,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from 'react-native'
import { useMyList, useActiveListId, useListFetching } from '@/store/list/hook'
import { setActiveList, updateUserListPosition } from '@/core/list'
import { getListMusics } from '@/utils/data'
import { useSurface, useTheme } from '@/store/theme/hook'
import Text from '@/components/common/Text'
import Image from '@/components/common/Image'
import { Icon } from '@/components/common/Icon'
import { SvgIcon } from '@/components/common/SvgIcon'
import { createStyle, toast } from '@/utils/tools'
import Input from '@/components/common/Input'
import { isMylistPageActive, setMylistBackHandler } from '@/utils/mylistBackState'
import { consumeOpenMyListRequest } from '@/core/openMyListRequest'
import { useStatusbarHeight } from '@/store/common/hook'
import { useHorizontalMode } from '@/utils/hooks'
import commonState from '@/store/common/state'
import playerState from '@/store/player/state'
import {
  getActiveNavId,
  getPlayingListId,
  isOnlinePlaylistNav,
  isUserListKey,
  registerListLocator,
} from '@/core/listLocator'
import MusicList from './MusicList'
import ListMenu, { type ListMenuType, type Position } from './MyList/ListMenu'
import ListNameEdit, { type ListNameEditType } from './MyList/ListNameEdit'
import ListMusicSort, { type ListMusicSortType } from './MyList/ListMusicSort'
import DuplicateMusic, { type DuplicateMusicType } from './MyList/DuplicateMusic'
import ListImportExport, { type ListImportExportType } from './MyList/ListImportExport'
import { handleRemove, handleSync } from './MyList/listAction'
import { LIST_IDS, LIST_SCROLL_POSITION_KEY } from '@/config/constant'
import { useBottomPlayerSafePadding } from '@/hooks/useBottomPlayerSafePadding'
import { getListPosition, saveListPosition } from '@/utils/data'
import { scaleSizeH, getPageScale, getIconSize, setSpText } from '@/utils/pixelRatio'
import { useWindowSize } from '@/utils/hooks'
import { useFontSize } from '@/store/common/hook'
import Loading from '@/components/common/Loading'
import { Navigation } from 'react-native-navigation'

const CARD_HEIGHT = scaleSizeH(90)
const LONG_PRESS_MS = 350
const DRAG_CANCEL_THRESHOLD = 6

interface ListItemInfo {
  id: string
  name: string
  cover: string
  total: number
  duration?: number
  isFixed: boolean
}

const parseInterval = (value: unknown): number => {
  if (typeof value === 'number') return value > 0 ? value : 0
  if (typeof value !== 'string' || !value) return 0
  const parts = value.split(':').map((n) => Number(n))
  if (parts.some((n) => !Number.isFinite(n))) return 0
  return parts.reduce((acc, n) => acc * 60 + n, 0)
}

const formatTotalDuration = (sec: number): string => {
  if (!Number.isFinite(sec) || sec <= 0) return ''
  const total = Math.round(sec)
  const h = Math.floor(total / 3600)
  const m = Math.floor((total % 3600) / 60)
  const s = total % 60
  const pad = (n: number) => (n < 10 ? `0${n}` : String(n))
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`
}

interface DragAnim {
  translateY: Animated.Value
  scale: Animated.Value
  opacity: Animated.Value
}

const ENTER_ANIM_MAX_INDEX = 12

const useEnterAnim = (index: number) => {
  const enabled = index >= 0 && index <= ENTER_ANIM_MAX_INDEX
  const progress = useRef(new Animated.Value(enabled ? 0 : 1)).current

  useEffect(() => {
    if (!enabled) return
    const animation = Animated.timing(progress, {
      toValue: 1,
      duration: 300,
      delay: index * 45,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    })
    animation.start()
    return () => animation.stop()
  }, [enabled, index, progress])

  return useMemo(
    () => ({
      opacity: progress,
      transform: [
        { translateY: progress.interpolate({ inputRange: [0, 1], outputRange: [14, 0] }) },
        { scale: progress.interpolate({ inputRange: [0, 1], outputRange: [0.97, 1] }) },
      ],
    }),
    [progress]
  )
}

const createAnim = (): DragAnim => ({
  translateY: new Animated.Value(0),
  scale: new Animated.Value(1),
  opacity: new Animated.Value(1),
})

type MenuPosition = { x: number; y: number; w: number; h: number }

const FixedPlaylistCard = memo(
  ({
    item,
    rowHeight,
    pageScale,
    onPress,
    onShowMenu,
    inset,
    enterIndex,
  }: {
    item: ListItemInfo
    rowHeight: number
    pageScale: number
    onPress: () => void
    onShowMenu: (item: ListItemInfo, position: MenuPosition) => void
    inset?: boolean
    enterIndex: number
  }) => {
    const theme = useTheme()
    // 与侧栏卡片同一个面：`useSurface()` 的玻璃纱，而不是主题里写死的 c-surface
    const surface = useSurface()
    const fetching = useListFetching(item.id)
    const moreButtonRef = useRef<TouchableOpacity>(null)
    const enter = useEnterAnim(enterIndex)
    const k = pageScale
    const s = (v: number) => Math.round(v * k)
    const si = (v: number) => Math.round(getIconSize(v) * k)
    const st = (v: number) => Math.round(setSpText(v) * k)

    const handleShowMenu = () => {
      if (moreButtonRef.current?.measure) {
        moreButtonRef.current.measure((fx, fy, width, height, px, py) => {
          onShowMenu(item, {
            x: Math.ceil(px),
            y: Math.ceil(py),
            w: Math.ceil(width),
            h: Math.ceil(height),
          })
        })
      }
    }

    return (
      <Animated.View
        style={[
          styles.cardContainer,
          { height: inset ? rowHeight - 8 : rowHeight, paddingHorizontal: s(15) },
          inset && [
            styles.insetCard,
            // 与侧栏同款：半透明玻璃纱
            { backgroundColor: surface.surface, borderColor: surface.border },
          ],
          enter,
        ]}
      >
        <TouchableOpacity onPress={onPress} style={styles.cardContent}>
          <Image
            url={item.cover}
            style={[styles.artwork, k > 1 && { width: s(70), height: s(70), borderRadius: s(8) }]}
          />
          <View style={[styles.info, k > 1 && { marginLeft: s(15) }]}>
            <Text
              numberOfLines={2}
              color={theme['c-font']}
              style={k > 1 ? { fontSize: st(16) } : undefined}
            >
              {item.name}
            </Text>
            {item.total > 0 ? (
              <Text
                size={12}
                color={theme['c-font-label']}
                style={k > 1 ? { fontSize: st(12) } : undefined}
              >
                {inset
                  ? `${item.total} 首歌曲${item.duration ? ` · ${formatTotalDuration(item.duration)}` : ''}`
                  : `${item.total} 首`}
              </Text>
            ) : null}
          </View>
          {fetching ? <Loading color={theme['c-font']} style={styles.loading} /> : null}
        </TouchableOpacity>
        <TouchableOpacity
          onPress={handleShowMenu}
          ref={moreButtonRef}
          style={[styles.moreBtn, k > 1 && { width: s(36) }]}
        >
          <Icon
            name="dots-vertical"
            color={theme['c-font-label']}
            size={12}
            rawSize={k > 1 ? si(12) : undefined}
          />
        </TouchableOpacity>
      </Animated.View>
    )
  }
)

const PlaylistCard = memo(
  ({
    item,
    userListIndex,
    rowHeight,
    pageScale,
    onPress,
    onShowMenu,
    isDragging,
    isDragSource,
    translateY,
    scale,
    opacity,
    zIndex,
    onLayoutHeight,
    onLongPressStart,
    onDragMove,
    onDragRelease,
    onDragCancel,
    onTouchStart,
    onTouchEnd,
    inset,
    enterIndex,
  }: {
    item: ListItemInfo
    userListIndex: number
    rowHeight: number
    pageScale: number
    onPress: () => void
    onShowMenu: (item: ListItemInfo, index: number, position: MenuPosition) => void
    isDragging: boolean
    isDragSource: boolean
    translateY: Animated.Value
    scale: Animated.Value
    opacity: Animated.Value
    zIndex: number
    onLayoutHeight: (index: number, height: number) => void
    onLongPressStart: (index: number) => void
    onDragMove: (dy: number) => void
    onDragRelease: () => void
    onDragCancel: () => void
    onTouchStart: () => void
    onTouchEnd: () => void
    inset?: boolean
    enterIndex: number
  }) => {
    const theme = useTheme()
    // 与侧栏卡片同一个面
    const surface = useSurface()
    const fetching = useListFetching(item.id)
    const moreButtonRef = useRef<TouchableOpacity>(null)
    const enter = useEnterAnim(enterIndex)
    const longPressTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
    const isActivatedRef = useRef(false)
    const k = pageScale
    const s = (v: number) => Math.round(v * k)
    const si = (v: number) => Math.round(getIconSize(v) * k)
    const st = (v: number) => Math.round(setSpText(v) * k)

    const clearLongPressTimer = () => {
      if (longPressTimer.current != null) {
        clearTimeout(longPressTimer.current)
        longPressTimer.current = null
      }
    }

    useEffect(() => {
      return () => {
        clearLongPressTimer()
      }
    }, [])

    const panResponder = useMemo(
      () =>
        PanResponder.create({
          onStartShouldSetPanResponder: () => false,
          onStartShouldSetPanResponderCapture: () => true,
          onMoveShouldSetPanResponder: (
            _e: GestureResponderEvent,
            gs: PanResponderGestureState
          ) => {
            if (!isActivatedRef.current) return false
            return Math.abs(gs.dy) > 1 || Math.abs(gs.dx) > 1
          },
          onMoveShouldSetPanResponderCapture: (
            _e: GestureResponderEvent,
            gs: PanResponderGestureState
          ) => {
            if (!isActivatedRef.current) return false
            return Math.abs(gs.dy) > 2
          },
          onPanResponderGrant: () => {
            onTouchStart()
            clearLongPressTimer()
            isActivatedRef.current = false
            longPressTimer.current = setTimeout(() => {
              longPressTimer.current = null
              isActivatedRef.current = true
              onLongPressStart(userListIndex)
            }, LONG_PRESS_MS)
          },
          onPanResponderMove: (_e, gs) => {
            if (!isActivatedRef.current) {
              if (
                Math.abs(gs.dy) > DRAG_CANCEL_THRESHOLD ||
                Math.abs(gs.dx) > DRAG_CANCEL_THRESHOLD
              ) {
                clearLongPressTimer()
              }
              return
            }
            onDragMove(gs.dy)
          },
          onPanResponderRelease: () => {
            onTouchEnd()
            clearLongPressTimer()
            if (isActivatedRef.current) {
              isActivatedRef.current = false
              onDragRelease()
            }
          },
          onPanResponderTerminate: () => {
            onTouchEnd()
            clearLongPressTimer()
            if (isActivatedRef.current) {
              isActivatedRef.current = false
              onDragCancel()
            }
          },
          onPanResponderTerminationRequest: () => !isActivatedRef.current,
        }),
      [
        userListIndex,
        onLongPressStart,
        onDragMove,
        onDragRelease,
        onDragCancel,
        onTouchStart,
        onTouchEnd,
      ]
    )

    const handleShowMenu = () => {
      if (moreButtonRef.current?.measure) {
        moreButtonRef.current.measure((fx, fy, width, height, px, py) => {
          onShowMenu(item, userListIndex, {
            x: Math.ceil(px),
            y: Math.ceil(py),
            w: Math.ceil(width),
            h: Math.ceil(height),
          })
        })
      }
    }

    const transform = isDragSource ? [{ translateY }, { scale }] : [{ translateY }]
    const elevation = isDragSource ? 8 : 0
    const shadowOpacity = isDragSource ? 0.25 : 0
    const backgroundColor = isDragSource
      ? theme['c-primary-background-active']
      : inset
        ? theme['c-content-background']
        : 'transparent'

    return (
      <Animated.View
        style={{
          transform,
          zIndex,
          elevation,
          shadowOpacity,
          shadowColor: '#000',
          shadowOffset: { width: 0, height: 2 },
          shadowRadius: 4,
          opacity: enter.opacity,
        }}
      >
        <Animated.View
          onLayout={(e) => onLayoutHeight(userListIndex, e.nativeEvent.layout.height)}
          style={[
            styles.cardContainer,
            {
              height: inset ? rowHeight - 8 : rowHeight,
              paddingHorizontal: s(15),
              backgroundColor,
              opacity,
            },
            inset && [
              styles.insetCard,
              // 与侧栏同款：半透明玻璃纱
              { backgroundColor: surface.surface, borderColor: surface.border },
            ],
            enter.transform,
          ]}
        >
        <TouchableOpacity onPress={onPress} style={styles.cardContent}>
          <Image
            url={item.cover}
            style={[styles.artwork, k > 1 && { width: s(70), height: s(70), borderRadius: s(8) }]}
          />
          <View style={[styles.info, k > 1 && { marginLeft: s(15) }]}>
            <Text
              numberOfLines={2}
              color={theme['c-font']}
              style={k > 1 ? { fontSize: st(16) } : undefined}
            >
              {item.name}
            </Text>
            {item.total > 0 ? (
              <Text
                size={12}
                color={theme['c-font-label']}
                style={k > 1 ? { fontSize: st(12) } : undefined}
              >
                {inset
                  ? `${item.total} 首歌曲${item.duration ? ` · ${formatTotalDuration(item.duration)}` : ''}`
                  : `${item.total} 首`}
              </Text>
            ) : null}
          </View>
          {fetching ? <Loading color={theme['c-font']} style={styles.loading} /> : null}
        </TouchableOpacity>
        {!item.isFixed && (
          <View
            style={[styles.dragHandle, k > 1 && { paddingHorizontal: s(6), paddingVertical: s(6) }]}
            {...panResponder.panHandlers}
          >
            <SvgIcon
              name="drag-handle"
              color={theme['c-font-label']}
              size={21}
              rawSize={k > 1 ? si(21) : undefined}
            />
          </View>
        )}
        <TouchableOpacity
          onPress={handleShowMenu}
          ref={moreButtonRef}
          style={[styles.moreBtn, k > 1 && { width: s(36) }]}
        >
          <Icon
            name="dots-vertical"
            color={theme['c-font-label']}
            size={12}
            rawSize={k > 1 ? si(12) : undefined}
          />
        </TouchableOpacity>
        </Animated.View>
      </Animated.View>
    )
  }
)

export default memo(
  ({ onExit, initialListId }: { onExit?: () => void; initialListId?: string | null }) => {
    const theme = useTheme()
    const surface = useSurface()
    const bottomSafePadding = useBottomPlayerSafePadding()
    const statusBarHeight = useStatusbarHeight()
    const showOwnHeader = Boolean(onExit)
  const edgeSwipe = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: (evt) => {
        const take = evt.nativeEvent.pageX <= 30
        if (__DEV__) console.log(`[edgeSwipe] start pageX=${evt.nativeEvent.pageX} take=${take}`)
        return take
      },
      onMoveShouldSetPanResponder: (_evt, g) => {
        const take = Math.abs(g.dx) > 8 && Math.abs(g.dx) > Math.abs(g.dy)
        if (__DEV__) console.log(`[edgeSwipe] move dx=${Math.round(g.dx)} dy=${Math.round(g.dy)} take=${take}`)
        return take
      },
      onPanResponderRelease: (_evt, g) => {
        const hit = g.dx > 50 && Math.abs(g.dx) > Math.abs(g.dy) * 1.5
        if (__DEV__) console.log(`[edgeSwipe] release dx=${Math.round(g.dx)} hit=${hit} hasExit=${Boolean(onExit)}`)
        if (hit) onExit?.()
      },
    })
  ).current
    const useCardRows = true
    const allList = useMyList()
    const activeListId = useActiveListId()
    const isHorizontalMode = useHorizontalMode()
    const [searchOpen, setSearchOpen] = useState(false)
    const [keyword, setKeyword] = useState('')
    const [sortMode, setSortMode] = useState<'default' | 'name' | 'count'>('default')
    const sortBtnRef = useRef<TouchableOpacity>(null)
    const [sortMenuPos, setSortMenuPos] = useState<{ x: number; y: number; w: number } | null>(null)
    const columnCount = isHorizontalMode ? 2 : 1
    const flatListRef = useRef<FlatList>(null)

    const { width } = useWindowSize()
    const fontSize = useFontSize()
    const pageScale = useMemo(() => getPageScale(width), [width])
    const rowHeight = pageScale === 1 ? CARD_HEIGHT : Math.round(90 * pageScale * fontSize)

    const [rootLayoutKey, setRootLayoutKey] = useState('')
    const handleRootLayout = (e: {
      nativeEvent: { layout: { width: number; height: number } }
    }) => {
      const { width, height } = e.nativeEvent.layout
      const key = `${Math.round(width)}x${Math.round(height)}`
      setRootLayoutKey((prev) => (prev === key ? prev : key))
    }
    const restoredRef = useRef(false)

    const [listInfoMap, setListInfoMap] = useState<
      Map<string, { cover: string; total: number; duration: number }>
    >(new Map())
    const [isLoading, setIsLoading] = useState(true)
    const [hasError, setHasError] = useState(false)
    const [showMusicList, setShowMusicList] = useState(Boolean(initialListId))
    const [isTouchingDragHandle, setIsTouchingDragHandle] = useState(false)
    const isFirstLoadRef = useRef(true)

    const handleBackToList = useCallback(() => {
      setShowMusicList(false)
      setActiveList(LIST_IDS.DEFAULT)
    }, [])

    const handleBackFromDetail = useCallback(() => {
      if (initialListId && onExit) {
        onExit()
        return
      }
      handleBackToList()
    }, [initialListId, onExit, handleBackToList])

    const showMusicListRef = useRef(false)
    useEffect(() => {
      showMusicListRef.current = showMusicList
      setMylistBackHandler(showMusicList ? handleBackFromDetail : null)
    }, [showMusicList, handleBackFromDetail])

    useEffect(() => {
      const openPlayingList = () => {
        global.lx.jumpMyListPosition = true
        const listId = getPlayingListId()
        if (listId) setActiveList(listId)
        setShowMusicList(true)
        return true
      }
      return registerListLocator(isUserListKey, {
        navId: () => {
          const current = getActiveNavId()
          return isOnlinePlaylistNav(current) ? current : 'nav_my_playlist'
        },
        isActive: () => isOnlinePlaylistNav(getActiveNavId()),
        activate: openPlayingList,
        scroll: () => {},
      })
    }, [])

    const openListExplicitly = useCallback((listId: string) => {
      global.lx.jumpMyListPosition = false
      setActiveList(listId)
      setShowMusicList(true)
    }, [])

    useEffect(() => {
      const handleOpenMyList = (listId: string) => {
        if (!listId || listId === LIST_IDS.TEMP) return
        openListExplicitly(listId)
      }
      global.app_event.on('openMyList', handleOpenMyList)
      return () => {
        global.app_event.off('openMyList', handleOpenMyList)
      }
    }, [openListExplicitly])

    useEffect(() => {
      const pending = initialListId ?? consumeOpenMyListRequest()
      if (pending) openListExplicitly(pending)
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [openListExplicitly])

    useEffect(() => {
      if (showMusicList) return
      restoredRef.current = false
    }, [showMusicList])

    useEffect(() => {
      if (showMusicList || isLoading || restoredRef.current) return
      let cancelled = false
      void getListPosition(LIST_SCROLL_POSITION_KEY).then((offset) => {
        if (cancelled) return
        flatListRef.current?.scrollToOffset({ offset, animated: false })
        restoredRef.current = true
      })
      return () => {
        cancelled = true
      }
    }, [showMusicList, isLoading])

    const handleScroll = ({ nativeEvent }: NativeSyntheticEvent<NativeScrollEvent>) => {
      if (!restoredRef.current) return
      void saveListPosition(LIST_SCROLL_POSITION_KEY, nativeEvent.contentOffset.y)
    }

    useEffect(() => {
      const onBackPress = () => {
      if (!showOwnHeader && !isMylistPageActive()) return false
        if (commonState.componentIds.length > 1) {
          return false
        }
        if (showMusicListRef.current) {
          handleBackFromDetail()
          return true
        }
        if (onExit) {
          onExit()
          return true
        }
        return false
      }

      const subscription = BackHandler.addEventListener('hardwareBackPress', onBackPress)
      return () => {
        subscription.remove()
      }
    }, [handleBackFromDetail, onExit])

    const heightsRef = useRef<number[]>([])
    const animsRef = useRef<DragAnim[]>([])
    const [draggingIndex, setDraggingIndex] = useState<number | null>(null)
    const draggingIndexRef = useRef<number | null>(null)
    const targetIndexRef = useRef<number | null>(null)
    const lastTargetRef = useRef<number | null>(null)

    const listMenuRef = useRef<ListMenuType>(null)
    const listNameEditRef = useRef<ListNameEditType>(null)
    const listMusicSortRef = useRef<ListMusicSortType>(null)
    const duplicateMusicRef = useRef<DuplicateMusicType>(null)
    const listImportExportRef = useRef<ListImportExportType>(null)

    const userLists = useMemo(
      () => allList.filter((l) => l.id !== LIST_IDS.DEFAULT && l.id !== LIST_IDS.LOVE),
      [allList]
    )

    if (animsRef.current.length !== userLists.length) {
      if (animsRef.current.length < userLists.length) {
        for (let i = animsRef.current.length; i < userLists.length; i++) {
          animsRef.current.push(createAnim())
        }
      } else {
        animsRef.current.length = userLists.length
      }
      heightsRef.current.length = userLists.length
    }

    const fetchListInfo = useCallback(async (listId: string) => {
      try {
        const musics = await getListMusics(listId)
        const cover = musics.length > 0 ? musics[0].meta?.picUrl || '' : ''
        const duration = musics.reduce(
          (acc, m) => acc + parseInterval((m.meta as any)?.interval),
          0
        )
        return { cover, total: musics.length, duration }
      } catch {
        return { cover: '', total: 0, duration: 0 }
      }
    }, [])

    const refreshListInfo = useCallback(
      async (isBackgroundRefresh = false) => {
        if (!isBackgroundRefresh) {
          setIsLoading(true)
        }
        setHasError(false)
        try {
          const newMap = new Map<string, { cover: string; total: number; duration: number }>()
          for (const list of allList) {
            const info = await fetchListInfo(list.id)
            newMap.set(list.id, info)
          }
          setListInfoMap(newMap)
        } catch {
          setHasError(true)
        } finally {
          setIsLoading(false)
          isFirstLoadRef.current = false
        }
      },
      [allList, fetchListInfo]
    )

    useEffect(() => {
      void refreshListInfo()
    }, [refreshListInfo])

    useEffect(() => {
      const subscription = Navigation.events().registerComponentDidAppearListener(
        ({ componentId: appearedId }) => {
          const homeId = commonState.componentIds.find((c) => c.name === 'home')?.id
          if (appearedId === homeId && !isFirstLoadRef.current) {
            void refreshListInfo(true)
          }
        }
      )
      return () => subscription.remove()
    }, [refreshListInfo])
    useEffect(() => {
      const handleListMusicUpdate = (ids: string[]) => {
        if (!ids.some((id) => allList.some((list) => list.id === id))) return
        void refreshListInfo(true)
      }
      global.app_event.on('myListMusicUpdate', handleListMusicUpdate)
      return () => global.app_event.off('myListMusicUpdate', handleListMusicUpdate)
    }, [allList, refreshListInfo])

    useEffect(() => {
      resetAllAnims()
    }, [resetAllAnims])

    useEffect(() => {
      const userListCount = userLists.length
      while (animsRef.current.length < userListCount) {
        animsRef.current.push(createAnim())
      }
      while (animsRef.current.length > userListCount) {
        animsRef.current.pop()
      }
      resetAllAnims()
    }, [allList, userLists, resetAllAnims])

    const prevActiveListIdRef = useRef(activeListId)
    useEffect(() => {
      const changed = prevActiveListIdRef.current !== activeListId
      prevActiveListIdRef.current = activeListId
      if (!changed) return
      if (activeListId && activeListId !== LIST_IDS.DEFAULT) {
        setShowMusicList(true)
      }
    }, [activeListId])

    const handleItemPress = useCallback(
      (item: ListItemInfo) => {
        openListExplicitly(item.id)
      },
      [openListExplicitly]
    )

    const listItems = useMemo(() => {
      const items = allList.map((list) => {
        const info = listInfoMap.get(list.id)
        return {
          id: list.id,
          name: list.name,
          cover: info?.cover || '',
          total: info?.total || 0,
          duration: info?.duration || 0,
          isFixed: list.id === LIST_IDS.DEFAULT || list.id === LIST_IDS.LOVE,
        }
      })
      if (sortMode === 'default') return items
      const head = items.filter((item) => item.isFixed)
      const tail = items.filter((item) => !item.isFixed)
      tail.sort((a, b) =>
        sortMode === 'name' ? a.name.localeCompare(b.name, 'zh-Hans-CN') : b.total - a.total
      )
      return [...head, ...tail]
    }, [allList, listInfoMap, keyword, sortMode])

    const handleLayoutHeight = useCallback((index: number, height: number) => {
      heightsRef.current[index] = height
    }, [])

    const resetAllAnims = useCallback(() => {
      for (const anim of animsRef.current) {
        anim.translateY.stopAnimation()
        anim.scale.stopAnimation()
        anim.opacity.stopAnimation()
        anim.translateY.setValue(0)
        anim.scale.setValue(1)
        anim.opacity.setValue(1)
      }
    }, [])

    const handleLongPressStart = useCallback((index: number) => {
      draggingIndexRef.current = index
      targetIndexRef.current = index
      lastTargetRef.current = index
      setDraggingIndex(index)
      setIsTouchingDragHandle(true)
      const anim = animsRef.current[index]
      if (!anim) return
      Animated.parallel([
        Animated.spring(anim.scale, { toValue: 1.03, useNativeDriver: true, friction: 7 }),
        Animated.timing(anim.opacity, { toValue: 0.92, duration: 120, useNativeDriver: true }),
      ]).start()
    }, [])

    const computeTargetIndex = useCallback((from: number, dy: number) => {
      const heights = heightsRef.current
      const n = heights.length
      if (n === 0) return from

      const cumulative: number[] = []
      let acc = 0
      for (let i = 0; i < n; i++) {
        cumulative.push(acc)
        acc += heights[i] ?? 0
      }
      const draggedHeight = heights[from] ?? 0
      const originalTop = cumulative[from] ?? 0
      const newCenter = originalTop + dy + draggedHeight / 2

      let target = from
      let minDist = Infinity
      for (let i = 0; i < n; i++) {
        const itemCenter = (cumulative[i] ?? 0) + (heights[i] ?? 0) / 2
        const dist = Math.abs(itemCenter - newCenter)
        if (dist < minDist) {
          minDist = dist
          target = i
        }
      }
      return target
    }, [])

    const animateLayout = useCallback((from: number, to: number) => {
      const heights = heightsRef.current
      const draggedHeight = heights[from] ?? 0
      if (draggedHeight <= 0) return
      for (let i = 0; i < animsRef.current.length; i++) {
        if (i === from) continue
        const anim = animsRef.current[i]
        let target = 0
        if (from < to) {
          if (i > from && i <= to) target = -draggedHeight
        } else if (from > to) {
          if (i >= to && i < from) target = draggedHeight
        }
        Animated.spring(anim.translateY, {
          toValue: target,
          useNativeDriver: true,
          friction: 9,
          tension: 70,
        }).start()
      }
    }, [])

    const handleDragMove = useCallback(
      (dy: number) => {
        const from = draggingIndexRef.current
        if (from == null) return
        const anim = animsRef.current[from]
        if (anim) anim.translateY.setValue(dy)
        const target = computeTargetIndex(from, dy)
        targetIndexRef.current = target
        if (target !== lastTargetRef.current) {
          lastTargetRef.current = target
          animateLayout(from, target)
        }
      },
      [computeTargetIndex, animateLayout]
    )

    const persistReorder = useCallback(
      (from: number, to: number) => {
        if (from === to) return
        const next = [...userLists]
        const [moved] = next.splice(from, 1)
        if (!moved) return
        next.splice(to, 0, moved)
        updateUserListPosition(to, [moved.id])
      },
      [userLists]
    )

    const handleDragRelease = useCallback(() => {
      const from = draggingIndexRef.current
      const to = targetIndexRef.current ?? from
      draggingIndexRef.current = null
      targetIndexRef.current = null
      lastTargetRef.current = null
      setDraggingIndex(null)
      setIsTouchingDragHandle(false)
      if (from == null) return
      resetAllAnims()
      if (to != null && to !== from) {
        persistReorder(from, to)
      }
    }, [persistReorder, resetAllAnims])

    const handleDragCancel = useCallback(() => {
      draggingIndexRef.current = null
      targetIndexRef.current = null
      lastTargetRef.current = null
      setDraggingIndex(null)
      setIsTouchingDragHandle(false)
      resetAllAnims()
    }, [resetAllAnims])

    const handleTouchStart = useCallback(() => {
      setIsTouchingDragHandle(true)
    }, [])

    const handleTouchEnd = useCallback(() => {
      setIsTouchingDragHandle(false)
    }, [])

    const showMenu = useCallback(
      (item: ListItemInfo, index: number, position: Position) => {
        const listInfo = allList.find((l) => l.id === item.id)
        if (listInfo) {
          listMenuRef.current?.show({ listInfo, index }, position)
        }
      },
      [allList]
    )

    if (__DEV__) {
      console.log(
        `[FlatListUI] overview=${!showMusicList} initialListId=${initialListId ?? 'null'} activeListId=${activeListId}`
      )
    }

    if (showMusicList) {
      // `insetTop`：内嵌用法（「我的」页）没有共用顶栏，详情页要自己让出状态栏，
      return <MusicList onBack={handleBackFromDetail} insetTop={showOwnHeader} />
    }

    const ownHeaderEl = showOwnHeader ? (
      <View style={[styles.ownHeader, { paddingTop: statusBarHeight }]}>
        <TouchableOpacity
          style={[
            styles.backBtn,
            { backgroundColor: theme['c-surface'], borderColor: theme['c-surface-border'] },
          ]}
          activeOpacity={0.6}
          onPress={onExit ?? (() => global.app_event.changeMenuVisible(true))}
          accessibilityRole="button"
          accessibilityLabel="返回"
        >
          <Icon name="chevron-left" size={18} color={theme['c-font']} />
        </TouchableOpacity>
        <Text size={22} color={theme['c-font']} numberOfLines={1} style={styles.ownHeaderTitle}>
          全部歌单
        </Text>
        <View style={styles.headerActions}>
          <TouchableOpacity
            style={styles.headerIconBtn}
            activeOpacity={0.6}
            onPress={() => {
              setSearchOpen((v) => !v)
              if (searchOpen) setKeyword('')
            }}
            accessibilityRole="button"
            accessibilityLabel="搜索歌单"
          >
            <Icon
              name="search-2"
              size={20}
              color={searchOpen ? theme['c-primary'] : theme['c-font']}
            />
          </TouchableOpacity>
          <TouchableOpacity
            ref={sortBtnRef}
            style={styles.headerIconBtn}
            activeOpacity={0.6}
            onPress={() => {
              sortBtnRef.current?.measureInWindow((x, y, w, h) => {
                setSortMenuPos({ x, y: y + h + 4, w })
              })
            }}
            accessibilityRole="button"
            accessibilityLabel="排序"
          >
            <Icon
              name="slider"
              size={20}
              color={sortMode === 'default' ? theme['c-font'] : theme['c-primary']}
            />
          </TouchableOpacity>
        </View>
      </View>
    ) : null

    const ownActionRowEl = showOwnHeader ? (
      <View style={styles.statRow}>
        <View style={styles.statLeft}>
          <Text size={13} color={theme['c-primary-font']} style={styles.statText}>
            {`${listItems.length} 个歌单`}
            {sortMode === 'name' ? ' · 按名称' : sortMode === 'count' ? ' · 按歌曲数' : ''}
          </Text>
        </View>
        <TouchableOpacity
          style={[
            styles.chip,
            {
              backgroundColor: surface.surface,
              borderColor: surface.border,
              borderWidth: StyleSheet.hairlineWidth,
            },
          ]}
          activeOpacity={0.7}
          onPress={() => listNameEditRef.current?.showCreate(userLists.length)}
          accessibilityRole="button"
        >
          <Icon name="add_folder" size={15} color={theme['c-primary']} />
          <Text size={12} color={theme['c-primary']} style={styles.chipText}>
            新建歌单
          </Text>
        </TouchableOpacity>
      </View>
    ) : null

    const sortMenuEl =
      showOwnHeader && sortMenuPos ? (
        <Modal transparent visible animationType="fade" onRequestClose={() => setSortMenuPos(null)}>
          <TouchableOpacity
            style={StyleSheet.absoluteFill}
            activeOpacity={1}
            onPress={() => setSortMenuPos(null)}
          />
          <View
            style={[
              styles.sortMenu,
              {
                top: sortMenuPos.y,
                right: Math.max(12, width - (sortMenuPos.x + sortMenuPos.w)),
                // 排序菜单：与底栏同款暗色卡
                backgroundColor: theme['c-music-bar'] || theme['c-page-base'],
                borderColor: theme['c-surface-border'],
              },
            ]}
          >
            {(
              [
                ['default', '默认顺序'],
                ['name', '按歌单名称'],
                ['count', '按歌曲数量'],
              ] as const
            ).map(([key, label]) => (
              <TouchableOpacity
                key={key}
                style={styles.sortMenuItem}
                activeOpacity={0.7}
                onPress={() => {
                  setSortMode(key)
                  setSortMenuPos(null)
                }}
              >
                <Text
                  size={14}
                  color={sortMode === key ? theme['c-primary'] : theme['c-font']}
                  numberOfLines={1}
                >
                  {label}
                </Text>
                {sortMode === key ? (
                  <Icon name="checkbox-marked" size={18} color={theme['c-primary']} />
                ) : null}
              </TouchableOpacity>
            ))}
          </View>
        </Modal>
      ) : null

    const ownSearchEl =
      showOwnHeader && searchOpen ? (
        <View style={styles.searchRow}>
          <Input
            value={keyword}
            onChangeText={setKeyword}
            placeholder="搜索所有歌单内的歌曲"
            returnKeyType="search"
            autoFocus
            onSubmitEditing={() => {
              const text = keyword.trim()
              if (!text) return
              global.app_event.triggerContextSearch('mylist', text)
            }}
            style={[styles.searchInput, { backgroundColor: theme['c-primary-input-background'] }]}
          />
        </View>
      ) : null

    if (hasError) {
      return (
        <View style={styles.content}>
          {ownHeaderEl}
          <View style={styles.errorContainer}>
            <Text size={16} color={theme['c-font']} style={styles.errorText}>
              加载失败
            </Text>
            <TouchableOpacity onPress={() => void refreshListInfo()} style={styles.retryButton}>
              <Text size={14} color={theme['c-primary-font']}>
                点击尝试重新加载
              </Text>
            </TouchableOpacity>
          </View>
        </View>
      )
    }

    const renderItem = ({ item, index }: { item: ListItemInfo; index: number }) => {
      const userListIndex = userLists.findIndex((l) => l.id === item.id)

      if (item.isFixed) {
        return (
          <View style={columnCount > 1 ? styles.columnItem : undefined}>
            <FixedPlaylistCard
              item={item}
              rowHeight={rowHeight}
              pageScale={pageScale}
              onPress={() => handleItemPress(item)}
              onShowMenu={(itemInfo, position) => showMenu(itemInfo, -1, position)}
              inset={useCardRows}
              enterIndex={index}
            />
          </View>
        )
      }
      const anim = animsRef.current[userListIndex] ?? createAnim()
      const isDragSource = draggingIndex === userListIndex

      return (
        <View style={columnCount > 1 ? styles.columnItem : undefined}>
          <PlaylistCard
            item={item}
            userListIndex={userListIndex}
            rowHeight={rowHeight}
            pageScale={pageScale}
            onPress={() => handleItemPress(item)}
            onShowMenu={showMenu}
            isDragging={draggingIndex != null}
            isDragSource={isDragSource}
            inset={useCardRows}
            translateY={anim.translateY}
            scale={anim.scale}
            opacity={anim.opacity}
            zIndex={isDragSource ? 10 : 1}
            onLayoutHeight={handleLayoutHeight}
            onLongPressStart={handleLongPressStart}
            onDragMove={handleDragMove}
            onDragRelease={handleDragRelease}
            onDragCancel={handleDragCancel}
            onTouchStart={handleTouchStart}
            onTouchEnd={handleTouchEnd}
            enterIndex={index}
          />
        </View>
      )
    }

    return (
      <View style={styles.content} onLayout={handleRootLayout}>
        {/*
          左边缘右滑返回的**独立热区**（2026-11-03 第三版）。
          前两版把这个 panResponder 挂在根 View 上，日志证明 `onStartShouldSetPanResponder`
          一次都没被调用 —— 触摸被子级 `FlatList`（原生 ScrollView）接走了。
          这里改成一条 30dp 宽、绝对定位的透明条，它自己就是触摸目标，不参与父级协商。
        */}
        {showOwnHeader ? (
          <View style={styles.edgeSwipeArea} {...edgeSwipe.panHandlers} />
        ) : null}
        {ownHeaderEl}
        {ownActionRowEl}
        {ownSearchEl}
        {sortMenuEl}
        {isLoading ? (
          <View style={styles.loadingContainer}>
            <ActivityIndicator color={theme['c-primary-font']} size="large" />
          </View>
        ) : (
          <>
            <FlatList
              key={`mylist_grid_${columnCount}_${rootLayoutKey}`}
              ref={flatListRef}
              data={listItems}
              renderItem={renderItem}
              numColumns={columnCount}
              initialNumToRender={20}
              columnWrapperStyle={columnCount > 1 ? styles.columnWrapper : undefined}
              keyExtractor={(item) => item.id}
              onScroll={handleScroll}
              style={styles.listContainer}
              contentContainerStyle={[
                styles.listContentContainer,
                { paddingBottom: bottomSafePadding },
                useCardRows && styles.insetListContent,
              ]}
              scrollEnabled={draggingIndex == null}
              getItemLayout={(_, index) => ({
                length: rowHeight,
                offset: rowHeight * Math.floor(index / columnCount),
                index,
              })}
              refreshControl={
                <RefreshControl
                  refreshing={isLoading}
                  onRefresh={() => refreshListInfo(false)}
                  colors={[theme['c-primary-font']]}
                  enabled={!isTouchingDragHandle}
                />
              }
            />
            <ListNameEdit ref={listNameEditRef} />
            <ListMusicSort ref={listMusicSortRef} />
            <DuplicateMusic ref={duplicateMusicRef} />
            <ListImportExport ref={listImportExportRef} />
            <ListMenu
              ref={listMenuRef}
              onNew={(index) => listNameEditRef.current?.showCreate(index)}
              onRename={(info) => listNameEditRef.current?.show(info)}
              onSort={(info) => listMusicSortRef.current?.show(info)}
              onDuplicateMusic={(info) => duplicateMusicRef.current?.show(info)}
              onImport={(info, position) => listImportExportRef.current?.import(info, position)}
              onExport={(info, position) => listImportExportRef.current?.export(info, position)}
              onRemove={(info) => handleRemove(info)}
              onSync={(info) => handleSync(info)}
              onSelectLocalFile={(info, position) =>
                listImportExportRef.current?.selectFile(info, position)
              }
            />
          </>
        )}
      </View>
    )
  }
)

const styles = createStyle({
  content: {
    flex: 1,
  },
  /**
   * 左边缘右滑返回热区：透明、绝对定位、只占屏宽 30、盖在列表之上。
   * 宽度与 `MusicList` 的 `EDGE_SWIPE_WIDTH` 一致。
   */
  edgeSwipeArea: {
    position: 'absolute',
    left: 0,
    top: 0,
    bottom: 0,
    width: 30,
    zIndex: 20,
  },
  ownHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingLeft: 12,
    paddingRight: 12,
    paddingBottom: 6,
  },
  backBtn: {
    width: 34,
    height: 34,
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
    marginHorizontal: 2,
  },
  ownHeaderTitle: { flex: 1, marginLeft: 7, fontWeight: '500' },
  headerActions: { flexDirection: 'row', alignItems: 'center' },
  headerIconBtn: { padding: 6, marginLeft: 10, alignItems: 'center', justifyContent: 'center' },
  statRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingBottom: 8,
  },
  statLeft: { flex: 1, flexDirection: 'row', alignItems: 'center', minWidth: 0 },
  statText: { marginLeft: 0 },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
    marginLeft: 8,
  },
  chipText: { marginLeft: 4 },
  searchRow: { paddingHorizontal: 12, paddingBottom: 8 },
  searchInput: { borderRadius: 999, height: 36 },
  insetCard: {
    marginBottom: 8,
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    borderBottomWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden' as const,
  },
  insetListContent: {
    paddingHorizontal: 12,
  },
  sortMenu: {
    position: 'absolute',
    minWidth: 160,
    borderRadius: 12,
    borderWidth: 1,
    paddingVertical: 6,
  },
  sortMenuItem: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: 42,
    paddingHorizontal: 14,
  },
  listContainer: {
    flex: 1,
  },
  listContentContainer: {},
  columnWrapper: {
    justifyContent: 'flex-start',
  },
  columnItem: {
    width: '50%',
  },
  cardContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 15,
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(0,0,0,0.05)',
    overflow: 'hidden',
  },
  cardContent: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
  },
  artwork: {
    width: 70,
    height: 70,
    borderRadius: 8,
  },
  info: {
    flex: 1,
    marginLeft: 15,
  },
  loading: {
    marginLeft: 10,
  },
  dragHandle: {
    paddingHorizontal: 6,
    paddingVertical: 6,
    alignItems: 'center',
    justifyContent: 'center',
  },
  moreBtn: {
    height: '100%',
    width: 36,
    justifyContent: 'center',
    alignItems: 'center',
  },
  loadingContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  errorContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  errorText: {
    marginTop: 16,
    marginBottom: 20,
  },
  retryButton: {
    paddingVertical: 10,
    paddingHorizontal: 20,
    backgroundColor: 'rgba(0,0,0,0.1)',
    borderRadius: 8,
  },
})
