import { memo, useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import {
  BackHandler,
  FlatList,
  ScrollView,
  StyleSheet,
  TextInput as RNTextInput,
  TouchableOpacity,
  View,
} from 'react-native'
import PageContent from '@/components/PageContent'
import Text from '@/components/common/Text'
import { Icon } from '@/components/common/Icon'
import SwipeBackView from '@/components/common/SwipeBackView'
import Header, { type SortMode, type HeaderActionsProps } from './Header'
import TabBar, { type ManageTab } from './TabBar'
import ListItem from './ListItem'
import DownloadSettingsSections from '@/screens/Home/Views/Setting/settings/Download'
import { useDownloadTasks } from '@/store/download/hook'
import { useSurface, useTheme } from '@/store/theme/hook'
import { useStatusbarHeight } from '@/store/common/hook'
import { createStyle } from '@/utils/tools'
import { scaleSizeH } from '@/utils/pixelRatio'
import { setComponentId, requestFullscreenDetail, releaseFullscreenDetail } from '@/core/common'
import { COMPONENT_IDS, HEADER_HEIGHT as _HEADER_HEIGHT } from '@/config/constant'
import { removeTask, pauseAllTasks, resumeAllTasks, clearPendingTasks } from '@/core/download'
import { BOTTOM_PLAYER_HIDDEN_KEY } from '@/hooks/useHideBottomPlayer'

const SETTINGS_HEADER_HEIGHT = scaleSizeH(_HEADER_HEIGHT)

type Task = LX.Download.DownloadTask

const TAB_MATCH: Record<ManageTab, (task: Task) => boolean> = {
  download: task =>
    task.status === 'downloading' || task.status === 'waiting' || task.status === 'paused',
  upload: task => task.target != null && task.target !== 'local' && task.status !== 'error',
  failed: task => task.status === 'error',
  done: task => task.status === 'completed',
}

const EMPTY_TEXT: Record<ManageTab, string> = {
  download: '暂无进行中的下载',
  upload: '暂无进行中的上传',
  failed: '没有下载失败的歌曲',
  done: '还没有下载好的歌曲',
}

const SEARCH_PLACEHOLDER = '搜索已下载歌曲'

/**
 * 下载管理。
 *
 * 两种挂载形态：
 * - 默认（RNN push 屏，`DownloadBall` 等入口还在用）：自带返回箭头，并登记
 *   `BOTTOM_PLAYER_HIDDEN_KEY` 把底部播放器藏起来；
 * - `embedded`（2026-11-03 新增，供侧栏 pager 页 `Views/Download` 使用）：没有返回栈，
 *   不画返回箭头；底部播放器由 `useHideBottomPlayer` 的 `nav_download` 统一隐藏，
 *   不需要再走全屏计数，否则从下载页切走时计数不清零、播放器会一直不出现。
 */
export default memo(({
  componentId,
  embedded = false,
  renderTopBar,
}: {
  componentId?: string
  embedded?: boolean
  /**
   * 自定义页头（2026-11-03）。侧栏 pager 页传入 `PageTopBar`，本组件就不再画自己那条
   * 「下载」标题栏 —— 否则顶部会同时出现「汉堡 + 下载」和「下载 + 三个按钮」两行。
   */
  renderTopBar?: (api: HeaderActionsProps) => ReactNode
}) => {
  const theme = useTheme()
  const surface = useSurface()
  const statusBarHeight = useStatusbarHeight()

  useEffect(() => {
    if (embedded || !componentId) return
    setComponentId(COMPONENT_IDS.DOWNLOAD_MANAGER, componentId)
  }, [componentId, embedded])

  useEffect(() => {
    if (embedded) return
    requestFullscreenDetail(BOTTOM_PLAYER_HIDDEN_KEY)
    return () => {
      releaseFullscreenDetail(BOTTOM_PLAYER_HIDDEN_KEY)
    }
  }, [embedded])

  const tasks = useDownloadTasks()

  const [tab, setTab] = useState<ManageTab>('download')
  const [searchActive, setSearchActive] = useState(false)
  const [query, setQuery] = useState('')
  const [sort, setSort] = useState<SortMode>('default')
  const [settingsOpen, setSettingsOpen] = useState(false)

  const tabTasks = useMemo(() => {
    const keyword = query.trim().toLowerCase()
    const list = tasks.filter(task => {
      if (!TAB_MATCH[tab](task)) return false
      if (!keyword) return true
      return (
        (task.musicInfo.name ?? '').toLowerCase().includes(keyword) ||
        (task.musicInfo.singer ?? '').toLowerCase().includes(keyword)
      )
    })
    if (sort === 'title') {
      return [...list].sort((a, b) => (a.musicInfo.name ?? '').localeCompare(b.musicInfo.name ?? ''))
    }
    if (sort === 'size') {
      return [...list].sort((a, b) => (b.progress.total || 0) - (a.progress.total || 0))
    }
    return list
  }, [tasks, tab, query, sort])

  const hasActive = useMemo(
    () => tasks.some(task => task.status === 'downloading' || task.status === 'waiting'),
    [tasks]
  )
  const allPaused = useMemo(
    () => !hasActive && tasks.some(task => task.status === 'paused'),
    [tasks, hasActive]
  )
  const canClearQueue = useMemo(
    () => allPaused && tasks.some(task => task.status === 'waiting' || task.status === 'paused'),
    [tasks, allPaused]
  )

  const handleRemove = useCallback((id: string) => {
    removeTask(id)
  }, [])

  const closeSearch = useCallback(() => {
    setSearchActive(false)
    setQuery('')
  }, [])

  useEffect(() => {
    if (!settingsOpen) return
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      setSettingsOpen(false)
      return true
    })
    return () => {
      subscription.remove()
    }
  }, [settingsOpen])

  const renderContent = () => {
    if (tabTasks.length === 0) {
      return (
        <View style={styles.empty}>
          <Text color={theme['c-font-label']}>{EMPTY_TEXT[tab]}</Text>
        </View>
      )
    }
    return (
      <FlatList
        data={tabTasks}
        renderItem={({ item }) => <ListItem task={item} onRemove={handleRemove} />}
        keyExtractor={item => item.id}
        contentContainerStyle={styles.listContent}
        keyboardShouldPersistTaps="handled"
      />
    )
  }

  const body = (
      <View style={styles.container}>
        <View style={[styles.main, settingsOpen ? styles.hidden : null]}>
          {renderTopBar
            ? renderTopBar({
                searchActive,
                onToggleSearch: () => {
                  if (searchActive) closeSearch()
                  else setSearchActive(true)
                },
                sort,
                onSortChange: setSort,
                onOpenSettings: () => setSettingsOpen(true),
              })
            : (
                <Header
                  componentId={componentId}
                  showBack={!embedded}
                  searchActive={searchActive}
                  onToggleSearch={() => {
                    if (searchActive) closeSearch()
                    else setSearchActive(true)
                  }}
                  sort={sort}
                  onSortChange={setSort}
                  onOpenSettings={() => setSettingsOpen(true)}
                />
              )}

          {searchActive
            ? (
                <View
                  style={[
                    styles.searchRow,
                    {
                      backgroundColor: surface.surface,
                      borderColor: surface.border,
                      borderWidth: StyleSheet.hairlineWidth,
                    },
                  ]}
                >
                  <Icon name="search-2" size={16} color={theme['c-font-label']} />
                  <RNTextInput
                    style={[styles.searchInput, { color: theme['c-font'] }]}
                    placeholder={SEARCH_PLACEHOLDER}
                    placeholderTextColor={theme['c-font-label']}
                    value={query}
                    autoFocus
                    returnKeyType="search"
                    onChangeText={setQuery}
                  />
                  {query
                    ? (
                        <TouchableOpacity
                          onPress={() => setQuery('')}
                          style={styles.searchClear}
                          activeOpacity={0.7}
                          hitSlop={8}
                        >
                          <Icon name="close" size={16} color={theme['c-font-label']} />
                        </TouchableOpacity>
                      )
                    : null}
                </View>
              )
            : null}

          <TabBar tab={tab} onTabChange={setTab} />

          {tab === 'download' && (hasActive || allPaused) && (
            <View style={styles.queueRow}>
              <TouchableOpacity
                onPress={hasActive ? pauseAllTasks : resumeAllTasks}
                activeOpacity={0.7}
                style={styles.queueButton}
              >
                <Text size={14}>{hasActive ? '全部暂停' : '全部继续'}</Text>
              </TouchableOpacity>
              {canClearQueue
                ? (
                    <TouchableOpacity onPress={clearPendingTasks} activeOpacity={0.7}>
                      <Text size={14} color={theme['c-600']}>
                        清空待下载队列
                      </Text>
                    </TouchableOpacity>
                  )
                : null}
            </View>
          )}

          {renderContent()}
        </View>

        {settingsOpen
          ? (
              <SwipeBackView onBack={() => setSettingsOpen(false)} style={styles.settingsPanel}>
                <View style={{ height: statusBarHeight }} />
                <View style={styles.settingsHeader}>
                  <TouchableOpacity
                    onPress={() => setSettingsOpen(false)}
                    style={styles.settingsBack}
                    activeOpacity={0.7}
                  >
                    <Icon name="chevron-left" size={18} />
                  </TouchableOpacity>
                  <Text size={16} numberOfLines={1} style={styles.settingsTitle}>
                    下载设置
                  </Text>
                </View>
                <ScrollView
                  style={styles.settingsBody}
                  contentContainerStyle={styles.settingsContent}
                  keyboardShouldPersistTaps="handled"
                >
                  <DownloadSettingsSections />
                </ScrollView>
              </SwipeBackView>
            )
          : null}
      </View>
  )

  /*
    2026-11-03 用户报：下载页有一张「自己的」背景图，和其它页不一样（截图里两层图叠着）。

    根因：本组件一直用 `<PageContent>` 包着自己，而 `Home` 根已经有一层 `PageContent`（全局壁纸）。
    push 屏时它独占一个窗口，这层背景是对的；改成 pager 页内嵌后就成了**第二层壁纸**，
    叠在全局那层上面、还各自带不同的模糊/偏移，看起来就是"下载页有个独立背景图"。

    所以 embedded（侧栏 pager 页）时只渲染内容，背景交给 Home 根那一层。
  */
  return embedded ? body : <PageContent>{body}</PageContent>
})

const styles = createStyle({
  container: {
    flex: 1,
  },
  main: {
    flex: 1,
  },
  hidden: {
    display: 'none',
  },
  searchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginHorizontal: 16,
    marginVertical: 8,
    paddingHorizontal: 12,
    height: 40,
    borderRadius: 20,
    borderWidth: 1,
  },
  searchInput: {
    flex: 1,
    minWidth: 0,
    marginLeft: 8,
    padding: 0,
    fontSize: 14,
  },
  searchClear: {
    padding: 4,
  },
  queueRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingTop: 4,
    paddingBottom: 2,
  },
  queueButton: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 999,
  },
  listContent: {
    paddingHorizontal: 12,
    paddingTop: 4,
    paddingBottom: 90,
  },
  empty: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingBottom: 80,
  },
  settingsPanel: {
    flex: 1,
  },
  settingsHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 4,
    height: SETTINGS_HEADER_HEIGHT,
  },
  settingsBack: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  settingsTitle: {
    flex: 1,
  },
  settingsBody: {
    flex: 1,
  },
  settingsContent: {
    paddingHorizontal: 14,
    paddingBottom: 40,
  },
})
