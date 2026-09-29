import { memo, useCallback, useMemo, useState, useEffect, useRef } from 'react'
import {
  View,
  TouchableOpacity,
  FlatList,
  ActivityIndicator,
  RefreshControl,
  Animated,
  PanResponder,
  BackHandler,
  type GestureResponderEvent,
  type PanResponderGestureState,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from 'react-native'
import { useMyList, useActiveListId, useListFetching } from '@/store/list/hook'
import { setActiveList, updateUserListPosition } from '@/core/list'
import { getListMusics, getListPrevSelectId } from '@/utils/data'
import { useTheme } from '@/store/theme/hook'
import Text from '@/components/common/Text'
import Image from '@/components/common/Image'
import { Icon } from '@/components/common/Icon'
import { SvgIcon } from '@/components/common/SvgIcon'
import { createStyle } from '@/utils/tools'
import { isMylistPageActive, setMylistBackHandler } from '@/utils/mylistBackState'
import { useHorizontalMode } from '@/utils/hooks'
import commonState from '@/store/common/state'
import playerState from '@/store/player/state'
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
  isFixed: boolean
}

interface DragAnim {
  translateY: Animated.Value
  scale: Animated.Value
  opacity: Animated.Value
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
  }: {
    item: ListItemInfo
    rowHeight: number
    pageScale: number
    onPress: () => void
    onShowMenu: (item: ListItemInfo, position: MenuPosition) => void
  }) => {
    const theme = useTheme()
    const fetching = useListFetching(item.id)
    const moreButtonRef = useRef<TouchableOpacity>(null)
    // 整页等比缩放（基准 = 用户手机横屏 869dp，见 getPageScale）：
    // 手机（≤869）k=1，所有数值与原状逐像素一致；大屏整页同乘一个系数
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
      <Animated.View style={[styles.cardContainer, { height: rowHeight, paddingHorizontal: s(15) }]}>
        <TouchableOpacity onPress={onPress} style={styles.cardContent}>
          <Image
            url={item.cover}
            style={[styles.artwork, k > 1 && { width: s(70), height: s(70), borderRadius: s(8) }]}
          />
          <View style={[styles.info, k > 1 && { marginLeft: s(15) }]}>
            <Text numberOfLines={2} color={theme['c-font']} style={k > 1 ? { fontSize: st(16) } : undefined}>
              {item.name}
            </Text>
            {item.total > 0 ? (
              <Text size={12} color={theme['c-font-label']} style={k > 1 ? { fontSize: st(12) } : undefined}>
                {item.total} 首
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
            color={theme['c-350']}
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
  }) => {
    const theme = useTheme()
    const fetching = useListFetching(item.id)
    const moreButtonRef = useRef<TouchableOpacity>(null)
    const longPressTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
    const isActivatedRef = useRef(false)
    // 整页等比缩放（基准 = 用户手机横屏 869dp，见 getPageScale）：
    // 手机（≤869）k=1，所有数值与原状逐像素一致；大屏整页同乘一个系数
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
    const backgroundColor = isDragSource ? theme['c-primary-background-active'] : 'transparent'

    return (
      <Animated.View
        onLayout={(e) => onLayoutHeight(userListIndex, e.nativeEvent.layout.height)}
        style={[
          styles.cardContainer,
          {
            height: rowHeight,
            paddingHorizontal: s(15),
            backgroundColor,
            opacity,
            transform,
            zIndex,
            elevation,
            shadowOpacity,
            shadowColor: '#000',
            shadowOffset: { width: 0, height: 2 },
            shadowRadius: 4,
          },
        ]}
      >
        <TouchableOpacity onPress={onPress} style={styles.cardContent}>
          <Image
            url={item.cover}
            style={[styles.artwork, k > 1 && { width: s(70), height: s(70), borderRadius: s(8) }]}
          />
          <View style={[styles.info, k > 1 && { marginLeft: s(15) }]}>
            <Text numberOfLines={2} color={theme['c-font']} style={k > 1 ? { fontSize: st(16) } : undefined}>
              {item.name}
            </Text>
            {item.total > 0 ? (
              <Text size={12} color={theme['c-font-label']} style={k > 1 ? { fontSize: st(12) } : undefined}>
                {item.total} 首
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
            color={theme['c-350']}
            size={12}
            rawSize={k > 1 ? si(12) : undefined}
          />
        </TouchableOpacity>
      </Animated.View>
    )
  }
)

export default memo(() => {
  const theme = useTheme()
  const bottomSafePadding = useBottomPlayerSafePadding()
  const allList = useMyList()
  const activeListId = useActiveListId()
  const isHorizontalMode = useHorizontalMode()
  const columnCount = isHorizontalMode ? 2 : 1
  const flatListRef = useRef<FlatList>(null)

  // 整页等比缩放（基准 = 用户手机横屏实测宽 869dp，见 getPageScale）：
  // 手机（≤869dp 任何状态）k 恒为 1，行高保持原 scaleSizeH 曲线逐像素不变；
  // 大屏（车机/投屏）k = W/869，行高、封面、文字、图标、间距全部同乘，
  // 整页比例与手机完全一致。任意 dp 宽度都有唯一确定的 k，连续适配无断档。
  const { width } = useWindowSize()
  const fontSize = useFontSize()
  const pageScale = useMemo(() => getPageScale(width), [width])
  const rowHeight = pageScale === 1 ? CARD_HEIGHT : Math.round(90 * pageScale * fontSize)

  // 容器尺寸变化（底栏播放器出现/消失、横竖屏切换）必须强制 FlatList 重挂载：
  // VirtualizedList 挂载后父容器高度再变化时，visibleLength 不会随之更新，
  // 虚拟化窗口冻结在 initialNumToRender（RN 默认 10）——表现为只渲染前 10 张歌单卡片，
  // 其余保持 getItemLayout 占位高度但内容空白，必须手动拖动触发 onScroll 才恢复（少数设备复现）。
  // 这里把容器尺寸并入 FlatList 的 key，尺寸一变即重挂载，虚拟化窗口重新计算。
  const [rootLayoutKey, setRootLayoutKey] = useState('')
  const handleRootLayout = (e: { nativeEvent: { layout: { width: number; height: number } } }) => {
    const { width, height } = e.nativeEvent.layout
    const key = `${Math.round(width)}x${Math.round(height)}`
    setRootLayoutKey((prev) => (prev === key ? prev : key))
  }
  // 恢复完成前禁止保存：FlatList 重挂载（从歌单详情返回）时初始 onScroll(offset=0)
  // 若保存会覆盖已记忆位置，导致永远回到顶部
  const restoredRef = useRef(false)

  const [listInfoMap, setListInfoMap] = useState<Map<string, { cover: string; total: number }>>(
    new Map()
  )
  const [isLoading, setIsLoading] = useState(true)
  const [hasError, setHasError] = useState(false)
  const [showMusicList, setShowMusicList] = useState(false)
  const [isTouchingDragHandle, setIsTouchingDragHandle] = useState(false)
  const isFirstLoadRef = useRef(true)

  const showMusicListRef = useRef(false)
  useEffect(() => {
    showMusicListRef.current = showMusicList
    // 同步到全局，让 Home 的 BackHandler 能检查到
    setMylistBackHandler(showMusicList ? handleBackToList : null)
  }, [showMusicList, handleBackToList])

  // 长按播放器跳转：卡片视图时先打开音乐列表，List.tsx 挂载后自行跳转
  useEffect(() => {
    const handleJumpPosition = () => {
      if (showMusicListRef.current) return
      // 卡片视图 → 设置 jumpMyListPosition 标志，List.tsx 挂载时会读取并跳转
      global.lx.jumpMyListPosition = true
      // 切换到正在播放的列表（如果有）
      const listId = playerState.playMusicInfo.listId
      if (listId && listId !== LIST_IDS.TEMP) {
        setActiveList(listId)
      }
      setShowMusicList(true)
    }
    global.app_event.on('jumpListPosition', handleJumpPosition)
    return () => {
      global.app_event.off('jumpListPosition', handleJumpPosition)
    }
  }, [])

  // 显式打开某个列表（卡片点击 / 侧边栏子菜单）：切到列表详情视图。
  // 这里必须绕开下面那个监听 activeListId 的 effect，原因见该 effect 上方注释。
  const openListExplicitly = useCallback((listId: string) => {
    // 显式选择优先：清掉可能残留的「跳到当前播放列表」标记。
    // 该标记由 jumpListPosition 流程设置、由 MusicList/List 挂载时消费；
    // 若 MusicList 已经打开时收到 jumpListPosition，标记不会被消费而残留下来，
    // 之后 List 再挂载就会跳到播放中的列表，覆盖用户刚点的列表。
    global.lx.jumpMyListPosition = false
    // setActiveList 内部会同步写 saveListPrevSelectId，
    // 保证 MusicList/List 与 ActiveList 挂载时读到的都是本次选择的列表
    setActiveList(listId)
    setShowMusicList(true)
  }, [])

  // 侧边栏「我的列表」子菜单的显式入口：无条件进入该列表的详情视图。
  // 不能依赖下面那个监听 activeListId 的 effect ——
  //   1) 用户点的列表恰好已经是 activeListId 时，setActiveList 会提前 return、不发事件，effect 不会执行；
  //   2) 试听列表（LIST_IDS.DEFAULT）被那个 effect 的判断显式排除，永远进不去。
  // 两种情况下用户都只会停在卡片总览，使子菜单失去意义。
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

  const handleBackToList = useCallback(() => {
    setShowMusicList(false)
    setActiveList(LIST_IDS.DEFAULT)
  }, [])

  // 从歌单详情返回列表视图（showMusicList 变 false）时重置恢复标记，
  // 让 FlatList 重新挂载后再次恢复上次位置
  useEffect(() => {
    if (showMusicList) return
    restoredRef.current = false
  }, [showMusicList])

  // 列表视图展示且数据就绪时，恢复上次滚动位置；
  // 恢复完成前 onScroll 不保存（防初始 offset=0 覆盖记忆）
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
      // ⚠️ 页面判定（2026-09-27）：与 NewListUI/CategoryList 同因 —— 主页各 nav 页是
      // PagerView 常驻、不卸载的，用户在我的列表打开详情后横向滑到别的页，本 handler
      // 仍挂着且注册时间晚于 Home 的兜底 handler（LIFO 后注册先执行），会抢走别的页的
      // 返回事件。可见页不是我的列表就一律不消费。
      if (!isMylistPageActive()) return false
      // 若有其他屏幕在栈顶（如 PlayDetail），优先交给 RNN 默认 pop 行为
      // 否则当 NewListUI 列表详情打开时进入 PlayDetail，第一次返回会被这里拦截
      // （关闭被盖住的列表详情），导致用户需要按两次返回才能退出 PlayDetail
      if (commonState.componentIds.length > 1) {
        return false
      }
      if (showMusicListRef.current) {
        handleBackToList()
        return true
      }
      return false
    }

    const subscription = BackHandler.addEventListener('hardwareBackPress', onBackPress)
    return () => {
      subscription.remove()
    }
  }, [handleBackToList])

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
      return { cover, total: musics.length }
    } catch {
      return { cover: '', total: 0 }
    }
  }, [])

  const refreshListInfo = useCallback(
    async (isBackgroundRefresh = false) => {
      // 首次加载显示 loading，后台刷新保留已有数据避免闪烁
      if (!isBackgroundRefresh) {
        setIsLoading(true)
      }
      setHasError(false)
      try {
        const newMap = new Map<string, { cover: string; total: number }>()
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

  // 兜底入口：其它流程（长按播放器定位、播放临时列表等）只改了 activeListId，
  // 这里跟随它的变化进入列表详情。注意试听列表（LIST_IDS.DEFAULT）被排除在外，
  // 因为「返回卡片总览」也会把 activeListId 置为 DEFAULT，放行会导致返回后立刻又被弹回列表。
  useEffect(() => {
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
    return allList.map((list) => {
      const info = listInfoMap.get(list.id)
      return {
        id: list.id,
        name: list.name,
        cover: info?.cover || '',
        total: info?.total || 0,
        isFixed: list.id === LIST_IDS.DEFAULT || list.id === LIST_IDS.LOVE,
      }
    })
  }, [allList, listInfoMap])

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

  if (showMusicList) {
    return <MusicList onBack={handleBackToList} />
  }

  if (hasError) {
    return (
      <View style={styles.errorContainer}>
        <Text size={16} color={theme['c-font']} style={styles.errorText}>
          加载失败
        </Text>
        <TouchableOpacity onPress={refreshListInfo} style={styles.retryButton}>
          <Text size={14} color={theme['c-primary-font']}>
            点击尝试重新加载
          </Text>
        </TouchableOpacity>
      </View>
    )
  }

  const renderItem = ({ item }: { item: ListItemInfo }) => {
    const userListIndex = userLists.findIndex((l) => l.id === item.id)

    if (item.isFixed) {
      return (
        <View style={isHorizontalMode ? styles.columnItem : undefined}>
          <FixedPlaylistCard
            item={item}
            rowHeight={rowHeight}
            pageScale={pageScale}
            onPress={() => handleItemPress(item)}
            onShowMenu={(itemInfo, position) => showMenu(itemInfo, -1, position)}
          />
        </View>
      )
    }
    const anim = animsRef.current[userListIndex] ?? createAnim()
    const isDragSource = draggingIndex === userListIndex

    return (
      <View style={isHorizontalMode ? styles.columnItem : undefined}>
        <PlaylistCard
          item={item}
          userListIndex={userListIndex}
          rowHeight={rowHeight}
          pageScale={pageScale}
          onPress={() => handleItemPress(item)}
          onShowMenu={showMenu}
          isDragging={draggingIndex != null}
          isDragSource={isDragSource}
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
        />
      </View>
    )
  }

  return (
    <View style={styles.content} onLayout={handleRootLayout}>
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
            // 兜底：极少数设备上播放后再进列表，虚拟化窗口不随滚动扩展（只渲染默认 10 项）。
            // 初始渲染量给到超过单屏容量（CARD_HEIGHT 固定，竖屏 1 列约 6~7 张、横屏 2 列约 10 张），
            // 即使窗口扩展失效首屏也是完整的。
            initialNumToRender={20}
            columnWrapperStyle={columnCount > 1 ? styles.columnWrapper : undefined}
            keyExtractor={(item) => item.id}
            onScroll={handleScroll}
            style={styles.listContainer}
            contentContainerStyle={[styles.listContentContainer, { paddingBottom: bottomSafePadding }]}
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
})

const styles = createStyle({
  content: {
    flex: 1,
  },
  listContainer: {
    flex: 1,
  },
  // 悬浮迷你播放器不再占据布局高度，列表底部留出它的高度，
  // 保证滑到底时最后一张歌单卡片仍可点到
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
