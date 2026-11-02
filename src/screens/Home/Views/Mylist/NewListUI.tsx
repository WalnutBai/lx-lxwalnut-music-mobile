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

export default memo(({ onExit }: { onExit?: () => void }) => {
  const theme = useTheme()
  const allList = useMyList()
  const bottomSafePadding = useBottomPlayerSafePadding()
  const [view, setView] = useState<ViewMode>('home')
  const viewRef = useRef<ViewMode>('home')
  const [navTarget, setNavTarget] = useState<NavTarget | null>(null)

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

  useEffect(() => {
    const handleNavTarget = (navId: NavTarget) => setNavTarget(navId)
    global.app_event.on('openMylistNavTarget', handleNavTarget)
    return () => global.app_event.off('openMylistNavTarget', handleNavTarget)
  }, [])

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
      <View style={styles.switcherWrap}>
        <PlatformSwitcher active="mylist" />
      </View>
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
  content: { paddingHorizontal: 12, paddingTop: 12 },
  row: { justifyContent: 'space-between' },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  retry: { marginTop: 16, paddingHorizontal: 20, paddingVertical: 12 },
})
