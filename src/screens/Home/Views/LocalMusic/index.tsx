// 本地音乐库页面入口：横向顶部标签栏（全部歌曲 / 文件夹 / 专辑 / 歌手 / 配置页）+ 右上角设置图标
// Tab 样式完全复刻 WebDAV 页面：仅文字变色 + 2px 下划线，无缩放/放大动画
// 无 PagerView：点击 Tab 直接条件渲染对应页面，杜绝切换卡顿与页面串台（状态隔离 + 路由绑定）
// 设置图标 → 下拉面板（图标+文字，常驻不自动关闭，点击面板外关闭）：
//   全部歌曲：排序(5种) / 正序-倒序 / 封面-序号切换 / 去重 / 搜索；专辑、歌手：网格-列表切换 / 按名称排序 / 正序-倒序 / 搜索
// 「搜索」项 → 在顶部 Tab 栏区域（覆盖 Tab 栏一行）显示输入框，再点或取消关闭
import { memo, useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { ScrollView, StyleSheet, TouchableOpacity, View } from 'react-native'
import Text from '@/components/common/Text'
import { Icon } from '@/components/common/Icon'
import Input, { type InputType } from '@/components/common/Input'
import { useTheme } from '@/store/theme/hook'
import { useI18n } from '@/lang'
import { toast } from '@/utils/tools'
import {
  loadLibraryFromCache,
  useLocalLibrary,
  removeDuplicateSongs,
  fillMissingCtimes,
  scanCovers,
  scanFolder,
} from './store'
import { loadUIPrefs, isUIPrefsLoaded, getUIPrefs, setUIPrefs } from './uiPrefs'
import { getLocalDownloadDir } from './utils'
import {
  LOCAL_MUSIC_SORT_ORDER,
  LOCAL_MUSIC_SORT_KEY_TEXT,
  type LocalMusicSortType,
} from './config'
import AllSongsTab from './views/AllSongsTab'
import FoldersTab from './views/FoldersTab'
import AlbumsTab from './views/AlbumsTab'
import ArtistsTab from './views/ArtistsTab'
import ConfigPage from './components/ConfigPage'

type ActiveTab = 'all' | 'folders' | 'albums' | 'artists' | 'config'
type ViewMode = 'grid' | 'list'
type SortOrder = 'asc' | 'desc'

// 固定排序：全部歌曲 → 文件夹 → 专辑 → 歌手 → 配置
const TABS: {
  id: ActiveTab
  key:
    | 'local_music_tab_all'
    | 'local_music_tab_folders'
    | 'local_music_tab_albums'
    | 'local_music_tab_artists'
    | 'local_music_tab_config'
}[] = [
  { id: 'all', key: 'local_music_tab_all' },
  { id: 'folders', key: 'local_music_tab_folders' },
  { id: 'albums', key: 'local_music_tab_albums' },
  { id: 'artists', key: 'local_music_tab_artists' },
  { id: 'config', key: 'local_music_tab_config' },
]

// 进入本地音乐页不再自动补扫下载目录：扫描与音质统计统一由
// ① 配置页「开始扫描」（全场扫描+音质） ② 手动下拉刷新 ③ 下载完成自动增量扫描 触发。

const TabButton = ({
  label,
  active,
  onPress,
  pill,
}: {
  label: string
  active: boolean
  onPress: () => void
  /** 搜索页同款胶囊模式：大胶囊容器内小胶囊高亮选中项（仅样式四乐库传入） */
  pill?: boolean
}) => {
  const theme = useTheme()
  if (pill) {
    return (
      <TouchableOpacity style={styles.tabPillBtn} activeOpacity={0.75} onPress={onPress}>
        <View
          style={[
            styles.tabPillItem,
            {
              // ⚠️ 未选中也必须显式 transparent：RN Android 动态首设背景会重建
              // 无圆角的 drawable，导致选中胶囊变方形（同 SearchPage 胶囊）
              backgroundColor: active ? theme['c-content-background'] : 'transparent',
            },
          ]}
        >
          <Text
            size={13}
            numberOfLines={1}
            color={active ? theme['c-font'] : theme['c-font-label']}
          >
            {label}
          </Text>
        </View>
      </TouchableOpacity>
    )
  }
  return (
    <TouchableOpacity style={styles.tab} onPress={onPress}>
      <Text
        style={{
          ...styles.tabText,
          borderBottomColor: active ? theme['c-primary-font-active'] : 'transparent',
        }}
        color={active ? theme['c-primary-font'] : theme['c-font']}
      >
        {label}
      </Text>
    </TouchableOpacity>
  )
}

/** 下拉面板选项行：图标 + 文字（选中高亮 + 勾选标记），点击不自动关闭面板 */
const PanelItem = ({
  icon,
  label,
  active,
  onPress,
}: {
  icon: string
  label: string
  active?: boolean
  onPress: () => void
}) => {
  const theme = useTheme()
  const color = active ? theme['c-primary'] : theme['c-font']
  return (
    <TouchableOpacity style={styles.panelItem} onPress={onPress} activeOpacity={0.5}>
      <Icon name={icon} color={color} size={14} />
      <Text size={13} color={color} style={styles.panelItemText} numberOfLines={1}>
        {label}
      </Text>
      {active ? <Icon name="checkbox-marked" color={theme['c-primary']} size={14} /> : null}
    </TouchableOpacity>
  )
}

/** 供外部（受控调用方）使用的 Tab 类型别名，别在别处再复写字面量联合 */
export type LocalMusicTab = ActiveTab

export default memo(
  ({
    pillTabs = false,
    hideTabBar = false,
    navIcon,
    activeTab: controlledTab,
    onChangeTab,
  }: {
    pillTabs?: boolean
    /**
     * 隐藏顶部 Tab **按钮**（只留右侧那颗工具齿轮），2026-10-30 新增，给推挤抽屉用。
     *
     * 为什么要它：抽屉已经承担了「切换库内视图」，页内再摆一排 Tab 就是**两个导航入口**
     * （下游 `LocalMusicScreen.kt:591-658` 的视图切换只在抽屉里）。
     * 只隐藏按钮、**保留齿轮**，是因为排序/视图切换/搜索这三样工具只在齿轮面板里，
     * 连齿轮一起藏掉会让这三样在页面上彻底没有入口。
     */
    hideTabBar?: boolean
    /**
     * 顶部行左侧的槽位（推挤抽屉的汉堡就放这里），2026-10-30 新增。
     *
     * 下游的汉堡是坐在页顶栏左侧的（`LocalMusicScreen.kt:351-355` 的 `navigationIcon`），
     * 不是浮在内容上的悬浮按钮。浮标会压住列表首行与内页顶栏，所以由页面把按钮交给这一行渲染。
     */
    navIcon?: ReactNode
    /**
     * 受控入口（2026-10-30 新增，为本地音乐推挤抽屉的「音乐库」卡接通）：
     * - 不传 → 组件自己管 Tab，**行为与改造前逐字一致**；
     * - 传了 → Tab 由外部持有，组件只渲染 `activeTab` 指向的视图并回调 `onChangeTab`。
     *
     * ⚠️ 五个视图（all/folders/albums/artists/config）就是上游的全部，下游那 11 个库内视图
     * 缺的 6 类（本地歌单/文件夹层次/作曲家/编曲家/作词家/年份/流派）上游没有对应视图，
     * 不要在调用方用「传同一个 Tab」假装有。
     * ⚠️ 外部接管后，`openLocalMusicSearchResult` 那条事件（`:181` 订阅）仍会通过 `onChangeTab`
     * 通知外部切 Tab —— 受控方必须接住，否则搜索跳转会没反应。
     */
    activeTab?: ActiveTab
    onChangeTab?: (tab: ActiveTab) => void
  }) => {
    const t = useI18n()
    const theme = useTheme()
    const library = useLocalLibrary()
    const [innerTab, setInnerTab] = useState<ActiveTab>('all')
    const activeTab = controlledTab ?? innerTab
    const setActiveTab = useCallback(
      (tab: ActiveTab) => {
        if (controlledTab == null) setInnerTab(tab)
        onChangeTab?.(tab)
      },
      [controlledTab, onChangeTab]
    )
    // 视图偏好（网格/列表、封面/序号）加载完成前不渲染子 Tab：
    // 否则首次进入会先以默认「列表」渲染一瞬、再恢复成记忆的「网格」，造成可见闪烁。
    // 非首次进入（内存已加载）初始即为 true，直接渲染，无空白。
    const [prefsReady, setPrefsReady] = useState(isUIPrefsLoaded())
    // 工具状态（由设置下拉面板控制；视图偏好 + 排序均持久化到 uiPrefs，重启后保持）
    const [sortType, setSortType] = useState<LocalMusicSortType>(getUIPrefs().sortType)
    const [sortOrder, setSortOrder] = useState<SortOrder>(getUIPrefs().sortOrder)
    const [showIndex, setShowIndex] = useState<boolean>(getUIPrefs().allShowIndex)
    const [albumsViewMode, setAlbumsViewMode] = useState<ViewMode>(getUIPrefs().albumsViewMode)
    const [artistsViewMode, setArtistsViewMode] = useState<ViewMode>(getUIPrefs().artistsViewMode)
    // 搜索：由设置面板「搜索」项触发，在顶部 Tab 栏区域（覆盖 Tab 栏一行）显示输入框，再点或取消关闭
    const [searchKeyword, setSearchKeyword] = useState('')
    const [searchBarVisible, setSearchBarVisible] = useState(false)
    const searchInputRef = useRef<InputType>(null)
    const [panelVisible, setPanelVisible] = useState(false)
    // 下拉刷新（更新软件自身下载目录）
    const [refreshing, setRefreshing] = useState(false)
    const refreshingRef = useRef(false)

    // 挂载时从缓存加载曲库（幂等）+ 加载 UI 偏好（视图模式/序号/排序记忆）
    // 曲库加载完成后补全旧缓存缺失的文件修改时间（保证「按时间」排序正确）。
    // 注：不再自动补扫下载目录/回填音质——扫描与音质统计只在用户「配置页开始扫描」、
    // 手动下拉刷新、以及下载完成自动增量扫描时进行，避免每次进入页面都全量扫文件
    useEffect(() => {
      void loadLibraryFromCache().then(() => {
        void fillMissingCtimes()
      })
      void loadUIPrefs().then((p) => {
        setShowIndex(p.allShowIndex)
        setAlbumsViewMode(p.albumsViewMode)
        setArtistsViewMode(p.artistsViewMode)
        setSortType(p.sortType)
        setSortOrder(p.sortOrder)
        setPrefsReady(true)
      })
    }, [])
    useEffect(() => {
      const handleContextResult = (
        kind: 'local-folder' | 'local-album' | 'local-artist',
        value: string
      ) => {
        setPanelVisible(false)
        setSearchBarVisible(true)
        setSearchKeyword(value)
        setActiveTab(
          kind === 'local-folder' ? 'folders' : kind === 'local-album' ? 'albums' : 'artists'
        )
      }
      global.app_event.on('openLocalMusicSearchResult', handleContextResult)
      return () => global.app_event.off('openLocalMusicSearchResult', handleContextResult)
    }, [])

    // 下拉刷新：强制扫描自身下载目录并入曲库（用户主动操作，不走节流）
    const handleRefresh = useCallback(async () => {
      if (refreshingRef.current) return
      refreshingRef.current = true
      setRefreshing(true)
      try {
        const dir = getLocalDownloadDir()
        const n = dir ? await scanFolder(dir) : 0
        if (n > 0) toast(t('local_music_scan_folder_done', { count: n }), 'long')
        else toast(t('local_music_scan_folder_empty'))
      } finally {
        refreshingRef.current = false
        setRefreshing(false)
      }
    }, [t])

    // —— 工具操作（下拉面板）——
    const handleToggleShowIndex = useCallback(() => {
      setShowIndex((v) => {
        const next = !v
        void setUIPrefs({ allShowIndex: next })
        return next
      })
    }, [])
    const handleToggleAlbumsViewMode = useCallback(() => {
      setAlbumsViewMode((v) => {
        const next = v === 'list' ? 'grid' : 'list'
        void setUIPrefs({ albumsViewMode: next })
        return next
      })
    }, [])
    const handleToggleArtistsViewMode = useCallback(() => {
      setArtistsViewMode((v) => {
        const next = v === 'list' ? 'grid' : 'list'
        void setUIPrefs({ artistsViewMode: next })
        return next
      })
    }, [])
    const handleRemoveDuplicates = useCallback(async () => {
      const n = await removeDuplicateSongs()
      if (n > 0) toast(t('local_music_remove_duplicates_success', { count: n }), 'long')
      else toast(t('local_music_remove_duplicates_empty'))
    }, [t])
    // 扫描封面：仅为无封面歌曲在线匹配封面
    const handleScanCovers = useCallback(async () => {
      setPanelVisible(false)
      const noCoverCount = library?.songs.filter((s) => !s.picUrl).length ?? 0
      if (noCoverCount === 0) {
        toast(t('local_music_scan_covers_empty'))
        return
      }
      toast(t('local_music_scan_covers_start', { count: noCoverCount }), 'long')
      const updated = await scanCovers()
      if (updated > 0) toast(t('local_music_scan_covers_done', { count: updated }), 'long')
      else toast(t('local_music_scan_covers_no_match'))
    }, [t, library])
    // 排序方式选择（持久化到 uiPrefs）
    const handleSetSortType = useCallback((s: LocalMusicSortType) => {
      setSortType(s)
      void setUIPrefs({ sortType: s })
    }, [])
    // 正序/倒序切换（持久化到 uiPrefs）
    const handleToggleSortOrder = useCallback(() => {
      setSortOrder((v) => {
        const next = v === 'asc' ? 'desc' : 'asc'
        void setUIPrefs({ sortOrder: next })
        return next
      })
    }, [])
    // 搜索：设置面板「搜索」项 → 关闭面板 + 在顶部 Tab 栏区域显示输入框并聚焦
    const handleSearch = useCallback(() => {
      setPanelVisible(false)
      setSearchBarVisible(true)
      requestAnimationFrame(() => searchInputRef.current?.focus())
    }, [])
    const handleCloseSearch = useCallback(() => {
      setSearchBarVisible(false)
      setSearchKeyword('')
    }, [])

    // —— 下拉面板内容（按当前 Tab 显示对应工具）——
    const renderPanelContent = () => {
      if (activeTab === 'all') {
        return (
          <>
            {LOCAL_MUSIC_SORT_ORDER.map((s) => (
              <PanelItem
                key={s}
                icon="list-order"
                label={t(LOCAL_MUSIC_SORT_KEY_TEXT[s])}
                active={sortType === s}
                onPress={() => handleSetSortType(s)}
              />
            ))}
            <View style={styles.panelDivider} />
            <PanelItem
              icon="list-order"
              label={sortOrder === 'asc' ? t('local_music_sort_asc') : t('local_music_sort_desc')}
              onPress={handleToggleSortOrder}
            />
            <PanelItem
              icon={showIndex ? 'album' : 'menu'}
              label={showIndex ? t('local_music_show_cover') : t('local_music_show_index')}
              onPress={handleToggleShowIndex}
            />
            <PanelItem
              icon="single-loop"
              label={t('local_music_remove_duplicates')}
              onPress={() => void handleRemoveDuplicates()}
            />
            <PanelItem icon="search-2" label={t('local_music_search')} onPress={handleSearch} />
            <PanelItem
              icon="download-2"
              label={t('local_music_scan_covers')}
              onPress={() => void handleScanCovers()}
            />
          </>
        )
      }
      if (activeTab === 'albums' || activeTab === 'artists') {
        const isGrid =
          activeTab === 'albums' ? albumsViewMode === 'grid' : artistsViewMode === 'grid'
        const onToggle =
          activeTab === 'albums' ? handleToggleAlbumsViewMode : handleToggleArtistsViewMode
        return (
          <>
            <PanelItem
              icon={isGrid ? 'album' : 'menu'}
              label={isGrid ? t('local_music_view_list') : t('local_music_view_grid')}
              onPress={onToggle}
            />
            <View style={styles.panelDivider} />
            {/* 专辑/歌手：固定「按名称」排序（高亮）+ 正序/倒序切换 */}
            <PanelItem
              icon="list-order"
              label={t('local_music_sort_name')}
              active
              onPress={() => {}}
            />
            <PanelItem
              icon="list-order"
              label={sortOrder === 'asc' ? t('local_music_sort_asc') : t('local_music_sort_desc')}
              onPress={handleToggleSortOrder}
            />
            <PanelItem icon="search-2" label={t('local_music_search')} onPress={handleSearch} />
          </>
        )
      }
      // 文件夹 / 配置页无工具
      return (
        <View style={styles.panelEmpty}>
          <Text size={12} color={theme['c-font-label']}>
            {t('local_music_no_tools')}
          </Text>
        </View>
      )
    }

    const songs = library?.songs ?? []

    return (
      <View style={{ flex: 1 }}>
        {/* 横向顶部标签栏（右侧设置图标；搜索入口在设置面板内）
          pillTabs = 搜索页同款「大胶囊包小胶囊」Tab（仅样式四乐库传入），默认保持下划线样式 */}
        <View style={pillTabs ? styles.tabsPillRow : styles.tabs}>
          {navIcon ? <View style={styles.navIconSlot}>{navIcon}</View> : null}
          {/* hideTabBar：抽屉已提供视图切换，这里只留右侧工具齿轮（见 props 注释） */}
          {hideTabBar ? null : pillTabs ? (
            <View
              style={[styles.tabsPill, { backgroundColor: theme['c-primary-light-700-alpha-500'] }]}
            >
              {TABS.map((tab) => (
                <TabButton
                  key={tab.id}
                  pill
                  label={t(tab.key)}
                  active={activeTab === tab.id}
                  onPress={() => setActiveTab(tab.id)}
                />
              ))}
            </View>
          ) : (
            TABS.map((tab) => (
              <TabButton
                key={tab.id}
                label={t(tab.key)}
                active={activeTab === tab.id}
                onPress={() => setActiveTab(tab.id)}
              />
            ))
          )}
          {/* 设置图标：打开/关闭工具下拉面板 */}
          <TouchableOpacity
            style={styles.settingBtn}
            activeOpacity={0.6}
            onPress={() => setPanelVisible((v) => !v)}
          >
            <Icon
              name="setting"
              color={panelVisible ? theme['c-primary'] : theme['c-font']}
              size={16}
            />
          </TouchableOpacity>
        </View>
        {/* 搜索输入框区域：absolute 覆盖顶部 Tab 栏一行（高度=Tab 栏高度），由设置面板「搜索」项触发 */}
        {searchBarVisible ? (
          <View style={[styles.searchBar, { backgroundColor: theme['c-content-background'] }]}>
            <Icon name="search-2" color={theme['c-font-label']} size={14} />
            <Input
              ref={searchInputRef}
              value={searchKeyword}
              onChangeText={setSearchKeyword}
              placeholder={t('list_search_placeholder')}
              clearBtn
              style={styles.searchInput}
            />
            <TouchableOpacity onPress={handleCloseSearch} style={styles.searchCancelBtn}>
              <Text color={theme['c-button-font']} size={13}>
                {t('list_select_cancel')}
              </Text>
            </TouchableOpacity>
          </View>
        ) : null}
        {/* 下拉面板：常驻（点选项不关闭），点击面板外（遮罩）关闭 */}
        {panelVisible ? (
          <>
            <TouchableOpacity style={styles.panelMask} onPress={() => setPanelVisible(false)} />
            <View style={[styles.panel, { backgroundColor: theme['c-content-background'] }]}>
              <ScrollView
                style={{ flex: 1 }}
                contentContainerStyle={{ paddingVertical: 6 }}
                showsVerticalScrollIndicator={false}
                bounces={false}
              >
                {renderPanelContent()}
              </ScrollView>
            </View>
          </>
        ) : null}
        {/* 路由绑定：每个 Tab 独立组件实例，点击哪个渲染哪个，无预加载无串台 */}
        {prefsReady ? (
          <>
            {activeTab === 'all' ? (
              <AllSongsTab
                songs={songs}
                sortType={sortType}
                sortOrder={sortOrder}
                showIndex={showIndex}
                searchKeyword={searchKeyword}
                refreshing={refreshing}
                onRefresh={() => void handleRefresh()}
                onSortTypeChange={setSortType}
                onShowIndexChange={handleToggleShowIndex}
              />
            ) : null}
            {activeTab === 'folders' ? (
              <FoldersTab
                songs={songs.filter((song) =>
                  [song.folder, song.folder.split('/').filter(Boolean).at(-1)].some((value) =>
                    (value ?? '').toLowerCase().includes(searchKeyword.toLowerCase())
                  )
                )}
                refreshing={refreshing}
                onRefresh={() => void handleRefresh()}
              />
            ) : null}
            {activeTab === 'albums' ? (
              <AlbumsTab
                songs={songs}
                viewMode={albumsViewMode}
                sortOrder={sortOrder}
                searchKeyword={searchKeyword}
                refreshing={refreshing}
                onRefresh={() => void handleRefresh()}
                onViewModeChange={handleToggleAlbumsViewMode}
              />
            ) : null}
            {activeTab === 'artists' ? (
              <ArtistsTab
                songs={songs}
                viewMode={artistsViewMode}
                sortOrder={sortOrder}
                searchKeyword={searchKeyword}
                refreshing={refreshing}
                onRefresh={() => void handleRefresh()}
                onViewModeChange={handleToggleArtistsViewMode}
              />
            ) : null}
            {activeTab === 'config' ? <ConfigPage /> : null}
          </>
        ) : null}
      </View>
    )
  }
)

const styles = StyleSheet.create({
  // 顶部行左侧槽位（汉堡）：右留 4，避免与后续 Tab/齿轮粘连
  navIconSlot: {
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 4,
  },
  tabs: {
    flexDirection: 'row',
    borderBottomWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
  },
  // 胶囊模式行：行高 40 与搜索浮层（absolute top:0 height:40）对齐，保证被完整覆盖
  tabsPillRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
  },
  // 搜索页同款大胶囊容器：显式高度 38（3+32+3），杜绝 Yoga 自动高度下嵌套 flex 塌陷
  tabsPill: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    height: 38,
    borderRadius: 20,
    padding: 3,
  },
  // 小胶囊按钮：显式高度 32（不再用 minHeight + flex 组合，那会在自动高度父容器里塌成 0）
  tabPillBtn: {
    flex: 1,
    height: 32,
  },
  tabPillItem: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 17,
    paddingHorizontal: 4,
  },
  tab: {
    flex: 1,
    alignItems: 'center',
  },
  tabText: {
    paddingTop: 10,
    paddingBottom: 8,
    borderBottomWidth: 2,
  },
  settingBtn: {
    paddingHorizontal: 12,
    paddingVertical: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  searchBar: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: 40,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 10,
    gap: 6,
    zIndex: 60,
  },
  searchInput: {
    flex: 1,
    height: 32,
    borderRadius: 6,
    backgroundColor: 'rgba(128,128,128,0.15)',
    paddingHorizontal: 10,
  },
  searchCancelBtn: {
    paddingLeft: 12,
    paddingRight: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  panelMask: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 0,
    bottom: 0,
    zIndex: 90,
  },
  panel: {
    position: 'absolute',
    top: 46,
    right: 6,
    zIndex: 91,
    width: 220,
    maxHeight: '75%',
    borderRadius: 8,
    elevation: 8,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.25,
    shadowRadius: 6,
  },
  panelItem: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    paddingVertical: 10,
    gap: 8,
  },
  panelItemText: {
    flex: 1,
  },
  panelDivider: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: 'rgba(128,128,128,0.25)',
    marginVertical: 4,
    marginHorizontal: 10,
  },
  panelEmpty: {
    paddingHorizontal: 16,
    paddingVertical: 12,
    alignItems: 'center',
  },
})
