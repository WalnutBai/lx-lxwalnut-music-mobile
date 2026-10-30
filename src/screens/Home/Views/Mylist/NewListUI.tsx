import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  ActivityIndicator,
  BackHandler,
  FlatList,
  RefreshControl,
  StyleSheet,
  View,
} from 'react-native'
import { Navigation } from 'react-native-navigation'
import OnlinePlaylistCard from '../OnlinePlaylistCard'
import PlatformSwitcher from '../PlatformSwitcher'
import MusicList from './MusicList'
import CategoryList from './CategoryList'
import SongList from '../SongList'
import Leaderboard from '../Leaderboard'
import LocalMusic from '../LocalMusic'
import { LIST_IDS } from '@/config/constant'
import { useBottomPlayerSafePadding } from '@/hooks/useBottomPlayerSafePadding'
import { getListMusics, setActiveList } from '@/core/list'
import { consumeOpenMyListRequest } from '@/core/openMyListRequest'
import { useMyList } from '@/store/list/hook'
import commonState from '@/store/common/state'
import playerState from '@/store/player/state'
import { useTheme } from '@/store/theme/hook'
import { useSettingValue } from '@/store/setting/hook'
import Text from '@/components/common/Text'
import { isMylistPageActive, setMylistBackHandler } from '@/utils/mylistBackState'
import { getUserListOrigin, type MyListCategory } from './listCategory'

type ViewMode = 'home' | 'music' | MyListCategory

type CardInfo = {
  key: string
  icon: string
  title: string
  count?: string
  subtitle: string
  listId?: string
  category?: MyListCategory
  navId?: 'nav_songlist' | 'nav_top' | 'nav_local_music'
}
type NavTarget = NonNullable<CardInfo['navId']>

/**
 * @param onExit 可选退出回调：在「卡片总览」这一层再按返回时触发。
 * 只给样式三的「我的」页内嵌用法传（`Views/OnlinePlaylist/index.tsx` 的 V3MinePage）——
 * 那里本组件是页内二级视图，返回必须能回到「我的」页，否则用户会卡在一个没有入口的孤岛。
 * 不传时行为与改动前完全一致（返回交给全局）。
 */
export default memo(({ onExit }: { onExit?: () => void }) => {
  const theme = useTheme()
  const allList = useMyList()
  const bottomSafePadding = useBottomPlayerSafePadding()
  const uiLayout = useSettingValue('list.uiLayout')
  const [view, setView] = useState<ViewMode>('home')
  const viewRef = useRef<ViewMode>('home')
  const [navTarget, setNavTarget] = useState<NavTarget | null>(null)

  // 页内视图（卡片）打开/关闭记录（2026-09-27 用户要求：卡片何时被打开、何时被关闭都要有日志）
  const prevViewStateRef = useRef<{ view: ViewMode; navTarget: NavTarget | null }>({
    view: 'home',
    navTarget: null,
  })
  useEffect(() => {
    const prev = prevViewStateRef.current
    if (prev.view !== view || prev.navTarget !== navTarget) {
      console.log(
        `[我的列表] 页内视图变化 | 视图 ${prev.view}→${view} 跳转页 ${prev.navTarget ?? '-'}→${navTarget ?? '-'} navActiveId=${commonState.navActiveId}`
      )
      prevViewStateRef.current = { view, navTarget }
    }
    viewRef.current = view
    if (navTarget) {
      setMylistBackHandler(() => {
        setNavTarget(null)
      })
    } else {
      // view 非 home：先退回卡片总览；已在卡片总览：有 onExit 就交给它（页内二级视图场景）
      setMylistBackHandler(view === 'home' ? (onExit ?? null) : () => setView('home'))
    }
    return () => setMylistBackHandler(null)
  }, [view, navTarget, onExit])

  useEffect(() => {
    const handleJumpPosition = () => {
      if (viewRef.current !== 'home') return
      const listId = playerState.playMusicInfo.listId
      if (!listId || listId === LIST_IDS.TEMP) return
      if (!allList.some((list) => list.id === listId)) return
      global.lx.jumpMyListPosition = true
      setActiveList(listId)
      setView('music')
    }
    global.app_event.on('jumpListPosition', handleJumpPosition)
    return () => global.app_event.off('jumpListPosition', handleJumpPosition)
  }, [allList])

  // 外部入口（深链「通过链接导入歌单」等）切换到子视图：新版布局下歌单/排行榜/本地音乐只在这里能打开
  useEffect(() => {
    const handleNavTarget = (navId: NavTarget) => setNavTarget(navId)
    global.app_event.on('openMylistNavTarget', handleNavTarget)
    return () => global.app_event.off('openMylistNavTarget', handleNavTarget)
  }, [])

  // 「显式打开某歌单详情」入口（样式四「我的」页点「我的收藏」等）：
  // 行为对齐 FlatListUI 的 openListExplicitly（openMyList 事件），但不清理
  // global.lx.jumpMyListPosition 标记——与本组件 openCard 路径一致，避免新增 global.lx 写入。
  // 事件 + 挂载消费双通道收敛到 openMyListRequest 的同一变量（幂等）：
  // 已挂载时事件立即生效；未挂载时（nav_love 页 rAF 后才 visible）挂载后消费。
  const tryConsumePendingOpen = useCallback(() => {
    const pending = consumeOpenMyListRequest()
    if (!pending) return
    setActiveList(pending)
    setView('music')
  }, [])
  useEffect(() => {
    tryConsumePendingOpen()
  }, [tryConsumePendingOpen])
  useEffect(() => {
    const handleOpenMyList = () => tryConsumePendingOpen()
    global.app_event.on('openMyList', handleOpenMyList)
    return () => global.app_event.off('openMyList', handleOpenMyList)
  }, [tryConsumePendingOpen])

  useEffect(() => {
    const handleBackPress = () => {
      // ⚠️ 页面判定（2026-09-27）：本组件挂在「我的列表」这一页，而主页各 nav 页是
      // PagerView 常驻、不卸载的。用户在我的列表打开卡片后横向滑到「在线列表」，本
      // handler 仍挂着且注册时间晚于 Home 的兜底 handler（LIFO 后注册先执行），会把
      // 在线列表的返回事件抢走，变成「人在在线列表，返回却关掉我的列表的卡片」。
      const pageActive = isMylistPageActive()
      console.log(
        `[我的列表] 返回事件 | navActiveId=${commonState.navActiveId} 我的列表页可见=${pageActive} 当前视图=${viewRef.current}`
      )
      if (!pageActive) return false
      if (commonState.componentIds.length > 1 || viewRef.current === 'home') return false
      setView('home')
      return true
    }
    const subscription = BackHandler.addEventListener('hardwareBackPress', handleBackPress)
    return () => subscription.remove()
  }, [])

  const [counts, setCounts] = useState<Map<string, number>>(new Map())
  const [loading, setLoading] = useState(true)
  const [hasError, setHasError] = useState(false)

  const refreshCounts = useCallback(async () => {
    setLoading(true)
    setHasError(false)
    try {
      const entries = await Promise.all(
        allList.map(async (list) => [list.id, (await getListMusics(list.id)).length] as const)
      )
      setCounts(new Map(entries))
    } catch {
      setHasError(true)
    } finally {
      setLoading(false)
    }
  }, [allList])

  useEffect(() => {
    void refreshCounts()
  }, [refreshCounts])

  useEffect(() => {
    const refresh = () => void refreshCounts()
    global.app_event.on('myListMusicUpdate', refresh)
    const subscription = Navigation.events().registerComponentDidAppearListener(
      ({ componentId }) => {
        const homeId = commonState.componentIds.find((item) => item.name === 'home')?.id
        if (componentId === homeId) refresh()
      }
    )
    return () => {
      global.app_event.off('myListMusicUpdate', refresh)
      subscription.remove()
    }
  }, [refreshCounts])

  const categoryCounts = useMemo(() => {
    const result: Record<MyListCategory, number> = { created: 0, collected: 0 }
    for (const list of allList) {
      if (list.id === LIST_IDS.DEFAULT || list.id === LIST_IDS.LOVE) continue
      result[getUserListOrigin(list)]++
    }
    return result
  }, [allList])

  const cards = useMemo<CardInfo[]>(
    () => [
      {
        key: LIST_IDS.DEFAULT,
        icon: 'music-list',
        title: '试听列表',
        count: `${counts.get(LIST_IDS.DEFAULT) ?? 0} 首`,
        subtitle: '',
        listId: LIST_IDS.DEFAULT,
      },
      {
        key: LIST_IDS.LOVE,
        icon: 'heartbeat',
        title: '我的收藏',
        count: `${counts.get(LIST_IDS.LOVE) ?? 0} 首`,
        subtitle: '',
        listId: LIST_IDS.LOVE,
      },
      {
        key: 'category-created',
        icon: 'music-list',
        title: '自建列表',
        count: `${categoryCounts.created} 个`,
        subtitle: '',
        category: 'created',
      },
      {
        key: 'category-collected',
        icon: 'heartbeat',
        title: '收藏和导入歌单',
        count: `${categoryCounts.collected} 个`,
        subtitle: '',
        category: 'collected',
      },
      {
        key: 'nav-songlist',
        icon: 'online-playlist',
        title: '歌单',
        subtitle: '浏览在线歌单',
        navId: 'nav_songlist',
      },
      {
        key: 'nav-top',
        icon: 'leaderboard',
        title: '排行榜',
        subtitle: '查看音乐排行榜',
        navId: 'nav_top',
      },
      {
        key: 'nav-local-music',
        icon: 'music-list',
        title: '本地音乐',
        subtitle: '浏览本地音乐',
        navId: 'nav_local_music',
      },
    ],
    [categoryCounts, counts]
  )

  const openCard = useCallback((card: CardInfo) => {
    // 卡片打开记录（2026-09-27 用户要求：卡片何时被打开、何时被关闭都要有日志）
    console.log(
      `[我的列表] 打开卡片 | key=${card.key} 标题=${card.title} listId=${card.listId ?? '-'} 分类=${card.category ?? '-'} 跳转页=${card.navId ?? '-'}`
    )
    if (card.listId) {
      setActiveList(card.listId)
      setView('music')
    } else if (card.category) {
      setView(card.category)
    } else if (card.navId) {
      setNavTarget(card.navId)
    }
  }, [])

  if (navTarget === 'nav_songlist') return <SongList />
  if (navTarget === 'nav_top') return <Leaderboard />
  if (navTarget === 'nav_local_music') return <LocalMusic />

  if (view === 'music') return <MusicList onBack={() => setView('home')} />
  if (view !== 'home') return <CategoryList category={view} onBack={() => setView('home')} />

  if (hasError) {
    return (
      <View style={styles.center}>
        <Text size={16}>列表加载失败</Text>
        <Text onPress={() => void refreshCounts()} color={theme['c-primary']} style={styles.retry}>
          点击重新加载
        </Text>
      </View>
    )
  }

  return (
    <View style={styles.container}>
      {uiLayout === 'v3' && (
        <View style={styles.switcherWrap}>
          <PlatformSwitcher active="mylist" />
        </View>
      )}
      {loading ? (
        <View style={styles.center}>
          <ActivityIndicator color={theme['c-primary']} size="large" />
        </View>
      ) : (
        <FlatList
          key="mylist_category_grid_2"
          data={cards}
          numColumns={2}
          keyExtractor={(item) => item.key}
          columnWrapperStyle={styles.row}
          contentContainerStyle={[styles.content, { paddingBottom: bottomSafePadding }]}
          refreshControl={
            <RefreshControl
              refreshing={loading}
              onRefresh={() => void refreshCounts()}
              colors={[theme['c-primary']]}
            />
          }
          renderItem={({ item }) => (
            <OnlinePlaylistCard
              columns={2}
              icon={item.icon}
              title={item.title}
              count={item.count}
              subtitle={item.subtitle}
              onPress={() => openCard(item)}
            />
          )}
        />
      )}
    </View>
  )
})

const styles = StyleSheet.create({
  container: { flex: 1 },
  switcherWrap: { paddingHorizontal: 12 },
  // paddingBottom 用悬浮播放器的安全高度（原来写死的 60 是按旧版固定播放器算的，偏小）
  content: { paddingHorizontal: 12, paddingTop: 12 },
  row: { justifyContent: 'space-between' },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  retry: { marginTop: 16, paddingHorizontal: 20, paddingVertical: 12 },
})
