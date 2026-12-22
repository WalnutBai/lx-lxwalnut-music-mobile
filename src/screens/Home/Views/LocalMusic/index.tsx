import { memo, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { ScrollView, StyleSheet, TouchableOpacity, View } from 'react-native'
import Text from '@/components/common/Text'
import { Icon } from '@/components/common/Icon'
import { SvgIcon } from '@/components/common/SvgIcon'
import Input, { type InputType } from '@/components/common/Input'
import { useSurface, useTheme } from '@/store/theme/hook'
import { useI18n } from '@/lang'
import { toast } from '@/utils/tools'
import {
  loadLibraryFromCache,
  useLocalLibrary,
  removeDuplicateSongs,
  fillMissingCtimes,
  scanCovers,
  scanFolder,
  startScan,
} from './store'
import { loadUIPrefs, isUIPrefsLoaded, getUIPrefs, setUIPrefs } from './uiPrefs'
import { getLocalDownloadDir } from './utils'
import {
  LOCAL_MUSIC_SORT_ORDER,
  LOCAL_MUSIC_SORT_KEY_TEXT,
  LOCAL_ALBUM_SORT_ORDER,
  LOCAL_ALBUM_SORT_KEY_TEXT,
  LOCAL_ARTIST_SORT_ORDER,
  LOCAL_ARTIST_SORT_KEY_TEXT,
  type LocalMusicSortType,
  type LocalAlbumSortType,
  type LocalArtistSortType,
} from './config'
import AllSongsTab from './views/AllSongsTab'
import MainTab from './views/MainTab'
import FoldersTab from './views/FoldersTab'
import AlbumsTab from './views/AlbumsTab'
import ArtistsTab from './views/ArtistsTab'
import ConfigPage from './components/ConfigPage'
import { isOwnDownloadDirScannable } from './scan'
import PageTopBar from '@/screens/Home/Vertical/PageTopBar'
import { pageTopBarHeight } from '@/screens/Home/Vertical/topBar'
import StatusBar from '@/components/common/StatusBar'
import { useStatusbarHeight } from '@/store/common/hook'
import { useWindowSize } from '@/utils/hooks'
import { getPageScaleSoft } from '@/utils/pixelRatio'

type ActiveTab = 'main' | 'all' | 'folders' | 'albums' | 'artists' | 'config'
type ViewMode = 'grid' | 'list'
type SortOrder = 'asc' | 'desc'

const TABS: {
  id: ActiveTab
  key:
    | 'local_main_tab'
    | 'local_music_tab_all'
    | 'local_music_tab_folders'
    | 'local_music_tab_albums'
    | 'local_music_tab_artists'
    | 'local_music_tab_config'
}[] = [
  { id: 'main', key: 'local_main_tab' },
  { id: 'all', key: 'local_music_tab_all' },
  { id: 'albums', key: 'local_music_tab_albums' },
  { id: 'artists', key: 'local_music_tab_artists' },
  { id: 'folders', key: 'local_music_tab_folders' },
  { id: 'config', key: 'local_music_tab_config' },
]

const TabButton = ({
  label,
  active,
  onPress,
}: {
  label: string
  active: boolean
  onPress: () => void
}) => {
  const theme = useTheme()
  const surface = useSurface()
  return (
    <TouchableOpacity
      style={[
        styles.tabPill,
        {
          backgroundColor: active ? surface.elevated : 'transparent',
        },
      ]}
      activeOpacity={0.75}
      onPress={onPress}
    >
      <Text size={13} numberOfLines={1} color={active ? theme['c-font'] : theme['c-font-label']}>
        {label}
      </Text>
    </TouchableOpacity>
  )
}

const ToolButton = ({
  icon,
  svgIcon,
  glyph,
  trailingGlyph,
  active,
  disabled,
  label,
  onPress,
}: {
  icon?: string
  svgIcon?: string
  glyph?: string
  trailingGlyph?: string
  active?: boolean
  disabled?: boolean
  label: string
  onPress: () => void
}) => {
  const theme = useTheme()
  const color = disabled ? theme['c-font-label'] : active ? theme['c-primary'] : theme['c-font']
  return (
    <TouchableOpacity
      style={[styles.toolBtn, disabled ? styles.toolBtnDisabled : null]}
      activeOpacity={disabled ? 1 : 0.6}
      onPress={disabled ? undefined : onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: disabled === true }}
    >
      <View style={styles.toolBtnInner}>
        {svgIcon ? <SvgIcon name={svgIcon} color={color} size={17} /> : null}
        {icon ? <Icon name={icon} color={color} size={trailingGlyph ? 14 : 17} /> : null}
        {glyph ? (
          <Text size={15} color={color} style={styles.toolGlyph}>
            {glyph}
          </Text>
        ) : null}
        {trailingGlyph ? (
          <Text size={10} color={color} style={styles.toolGlyphSmall}>
            {trailingGlyph}
          </Text>
        ) : null}
      </View>
    </TouchableOpacity>
  )
}

const PanelItem = ({
  icon,
  glyph,
  label,
  active,
  onPress,
}: {
  icon?: string
  glyph?: string
  label: string
  active?: boolean
  onPress: () => void
}) => {
  const theme = useTheme()
  const color = active ? theme['c-primary'] : theme['c-font']
  return (
    <TouchableOpacity style={styles.panelItem} onPress={onPress} activeOpacity={0.5}>
      <View style={styles.panelItemIcon}>
        {icon ? (
          <Icon name={icon} color={color} size={14} />
        ) : (
          <Text size={13} color={color} style={styles.panelGlyph}>
            {glyph}
          </Text>
        )}
      </View>
      <Text size={13} color={color} style={styles.panelItemText} numberOfLines={1}>
        {label}
      </Text>
      {active ? <Icon name="checkbox-marked" color={theme['c-primary']} size={14} /> : null}
    </TouchableOpacity>
  )
}

export default memo(
  ({
    hideTabBar = false,
    navIcon,
    toolsTarget = 'inline',
    activeTab: controlledTab,
    onChangeTab,
  }: {
    pillTabs?: boolean
    toolsTarget?: 'inline' | 'header'
    hideTabBar?: boolean
    navIcon?: ReactNode
    activeTab?: ActiveTab
    onChangeTab?: (tab: ActiveTab) => void
  }) => {
    const t = useI18n()
    const theme = useTheme()
    const surface = useSurface()
    const statusBarHeight = useStatusbarHeight()
    const { width: windowWidth } = useWindowSize()
    const searchScale = getPageScaleSoft(windowWidth)
    const searchSize = (v: number) => Math.round(v * searchScale)
    const library = useLocalLibrary()
    const [innerTab, setInnerTab] = useState<ActiveTab>('main')
    const activeTab = controlledTab ?? innerTab
    const setActiveTab = useCallback(
      (tab: ActiveTab) => {
        if (controlledTab == null) setInnerTab(tab)
        onChangeTab?.(tab)
      },
      [controlledTab, onChangeTab]
    )
    const [prefsReady, setPrefsReady] = useState(isUIPrefsLoaded())
    const [sortType, setSortType] = useState<LocalMusicSortType>(getUIPrefs().sortType)
    const [albumsSortType, setAlbumsSortType] = useState<LocalAlbumSortType>(
      getUIPrefs().albumsSortType
    )
    const [artistsSortType, setArtistsSortType] = useState<LocalArtistSortType>(
      getUIPrefs().artistsSortType
    )
    const [sortOrder, setSortOrder] = useState<SortOrder>(getUIPrefs().sortOrder)
    const [showIndex, setShowIndex] = useState<boolean>(getUIPrefs().allShowIndex)
    const [albumsViewMode, setAlbumsViewMode] = useState<ViewMode>(getUIPrefs().albumsViewMode)
    const [artistsViewMode, setArtistsViewMode] = useState<ViewMode>(getUIPrefs().artistsViewMode)
    const [searchKeyword, setSearchKeyword] = useState('')
    const [searchBarVisible, setSearchBarVisible] = useState(false)
    const searchInputRef = useRef<InputType>(null)
    const [sortMenuVisible, setSortMenuVisible] = useState(false)
    useEffect(() => {
      setSortMenuVisible(false)
    }, [activeTab])
    const [refreshing, setRefreshing] = useState(false)
    const refreshingRef = useRef(false)

    useEffect(() => {
      void loadLibraryFromCache().then(() => {
        void fillMissingCtimes()
      })
      void loadUIPrefs().then((p) => {
        setShowIndex(p.allShowIndex)
        setAlbumsViewMode(p.albumsViewMode)
        setArtistsViewMode(p.artistsViewMode)
        setSortType(p.sortType)
        setAlbumsSortType(p.albumsSortType)
        setArtistsSortType(p.artistsSortType)
        setSortOrder(p.sortOrder)
        setPrefsReady(true)
      })
    }, [])
    useEffect(() => {
      const handleContextResult = (
        kind: 'local-folder' | 'local-album' | 'local-artist',
        value: string
      ) => {
        setSortMenuVisible(false)
        setSearchBarVisible(true)
        setSearchKeyword(value)
        setActiveTab(
          kind === 'local-folder' ? 'folders' : kind === 'local-album' ? 'albums' : 'artists'
        )
      }
      global.app_event.on('openLocalMusicSearchResult', handleContextResult)
      return () => global.app_event.off('openLocalMusicSearchResult', handleContextResult)
    }, [])

    const handleRefresh = useCallback(async () => {
      if (refreshingRef.current) return
      refreshingRef.current = true
      setRefreshing(true)
      try {
        if (!isOwnDownloadDirScannable()) {
          toast(t('local_music_own_dir_excluded_tip'), 'long')
          const result = await startScan()
          if (result) toast(t('local_music_scan_done', { count: result.songs.length }), 'long')
          return
        }
        const dir = getLocalDownloadDir()
        const outcome = dir ? await scanFolder(dir) : { added: 0, denied: false }
        if (outcome.denied) toast(t('local_music_need_storage_permission_tip'), 'long')
        else if (outcome.queued) toast(t('local_music_scan_folder_queued'), 'long')
        else if (outcome.added > 0)
          toast(t('local_music_scan_folder_done', { count: outcome.added }), 'long')
        else toast(t('local_music_scan_folder_empty'))
      } finally {
        refreshingRef.current = false
        setRefreshing(false)
      }
    }, [t])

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
    const handleScanCovers = useCallback(async () => {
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
    const handleSetSortType = useCallback((s: LocalMusicSortType) => {
      setSortType(s)
      void setUIPrefs({ sortType: s })
      setSortMenuVisible(false)
    }, [])
    const handleSetAlbumsSortType = useCallback((s: LocalAlbumSortType) => {
      setAlbumsSortType(s)
      void setUIPrefs({ albumsSortType: s })
      setSortMenuVisible(false)
    }, [])
    const handleSetArtistsSortType = useCallback((s: LocalArtistSortType) => {
      setArtistsSortType(s)
      void setUIPrefs({ artistsSortType: s })
      setSortMenuVisible(false)
    }, [])
    const handleSetSortOrder = useCallback((o: SortOrder) => {
      setSortOrder(o)
      void setUIPrefs({ sortOrder: o })
      setSortMenuVisible(false)
    }, [])
    const handleSearch = useCallback(() => {
      setSortMenuVisible(false)
      setSearchBarVisible(true)
      requestAnimationFrame(() => searchInputRef.current?.focus())
    }, [])
    const handleCloseSearch = useCallback(() => {
      setSearchBarVisible(false)
      setSearchKeyword('')
    }, [])

    const renderSortItems = () => {
      if (activeTab === 'all') {
        return LOCAL_MUSIC_SORT_ORDER.map((s) => (
          <PanelItem
            key={s}
            icon="sort-outline"
            label={t(LOCAL_MUSIC_SORT_KEY_TEXT[s])}
            active={sortType === s}
            onPress={() => handleSetSortType(s)}
          />
        ))
      }
      if (activeTab === 'albums') {
        return LOCAL_ALBUM_SORT_ORDER.map((s) => (
          <PanelItem
            key={s}
            icon="sort-outline"
            label={t(LOCAL_ALBUM_SORT_KEY_TEXT[s])}
            active={albumsSortType === s}
            onPress={() => handleSetAlbumsSortType(s)}
          />
        ))
      }
      if (activeTab === 'artists') {
        return LOCAL_ARTIST_SORT_ORDER.map((s) => (
          <PanelItem
            key={s}
            icon="sort-outline"
            label={t(LOCAL_ARTIST_SORT_KEY_TEXT[s])}
            active={artistsSortType === s}
            onPress={() => handleSetArtistsSortType(s)}
          />
        ))
      }
      return null
    }

    const currentFieldKey =
      activeTab === 'all'
        ? LOCAL_MUSIC_SORT_KEY_TEXT[sortType]
        : activeTab === 'albums'
          ? LOCAL_ALBUM_SORT_KEY_TEXT[albumsSortType]
          : activeTab === 'artists'
            ? LOCAL_ARTIST_SORT_KEY_TEXT[artistsSortType]
            : 'local_music_sort_name'
    const currentFieldName = t(currentFieldKey).replace(/^(按|依)/, '')

    const renderSortMenu = () => {
      const fieldItems = activeTab === 'all' || activeTab === 'albums' || activeTab === 'artists'
      return (
        <>
          <PanelItem
            icon="sort-outline"
            label={`${currentFieldName}${t('local_music_sort_asc')}`}
            active={sortOrder === 'asc'}
            onPress={() => handleSetSortOrder('asc')}
          />
          <PanelItem
            icon="sort-outline"
            label={`${currentFieldName}${t('local_music_sort_desc')}`}
            active={sortOrder === 'desc'}
            onPress={() => handleSetSortOrder('desc')}
          />
          {fieldItems ? <View style={styles.panelDivider} /> : null}
          {fieldItems ? renderSortItems() : null}
        </>
      )
    }

    const showListTools = activeTab !== 'config' && activeTab !== 'main'
    const showViewTool = activeTab === 'all' || activeTab === 'albums' || activeTab === 'artists'
    const viewIsGrid =
      activeTab === 'all'
        ? showIndex
        : activeTab === 'albums'
          ? albumsViewMode === 'grid'
          : artistsViewMode === 'grid'
    const handleToggleView = useCallback(() => {
      if (activeTab === 'all') handleToggleShowIndex()
      else if (activeTab === 'albums') handleToggleAlbumsViewMode()
      else handleToggleArtistsViewMode()
    }, [activeTab, handleToggleShowIndex, handleToggleAlbumsViewMode, handleToggleArtistsViewMode])

    const toolsNode = useMemo(
      () => (
        <View style={styles.toolBar}>
          {activeTab === 'all' ? (
            <>
              <ToolButton
                svgIcon="dedupe"
                label={t('local_music_remove_duplicates')}
                onPress={() => void handleRemoveDuplicates()}
              />
              <ToolButton
                svgIcon="cover-match"
                label={t('local_music_scan_covers')}
                onPress={() => void handleScanCovers()}
              />
            </>
          ) : null}
          {showViewTool ? (
            <ToolButton
              icon={viewIsGrid ? 'album' : 'menu'}
              label={t(viewIsGrid ? 'local_music_view_list' : 'local_music_view_grid')}
              onPress={handleToggleView}
            />
          ) : null}
          {showListTools ? (
            <ToolButton
              icon="search-2"
              label={t('local_music_search')}
              active={searchBarVisible}
              onPress={searchBarVisible ? handleCloseSearch : handleSearch}
            />
          ) : null}
          {showListTools ? (
            <ToolButton
              icon="sort-outline"
              label={activeTab === 'all' ? t(LOCAL_MUSIC_SORT_KEY_TEXT[sortType]) : t('list_sort')}
              active={sortMenuVisible}
              onPress={() => setSortMenuVisible((v) => !v)}
            />
          ) : null}
        </View>
      ),
      [
        t,
        activeTab,
        showListTools,
        showViewTool,
        searchBarVisible,
        sortMenuVisible,
        sortOrder,
        sortType,
        viewIsGrid,
        handleCloseSearch,
        handleSearch,
        handleToggleView,
        handleRemoveDuplicates,
        handleScanCovers,
      ]
    )

    const songs = library?.songs ?? []

    return (
      <View style={{ flex: 1 }}>
        {toolsTarget === 'header' ? (
          <>
            <StatusBar />
            <PageTopBar title={t('nav_local_music')} right={toolsNode} />
          </>
        ) : null}
        {toolsTarget === 'inline' && (navIcon || showListTools) ? (
          <View style={styles.toolRow}>
            {navIcon ? <View style={styles.navIconSlot}>{navIcon}</View> : null}
            <View style={styles.toolBarWrap}>{toolsNode}</View>
          </View>
        ) : null}
        {searchBarVisible ? (
          <View style={styles.searchRow}>
            <Input
              ref={searchInputRef}
              value={searchKeyword}
              onChangeText={setSearchKeyword}
              placeholder={t('list_search_placeholder')}
              size={Math.round(14 * searchScale)}
              style={{
                ...styles.searchInput,
                backgroundColor: surface.surface,
                borderColor: surface.border,
                borderWidth: StyleSheet.hairlineWidth,
                height: searchSize(36),
                borderRadius: searchSize(11),
                paddingLeft: searchSize(34),
                paddingRight: searchSize(12),
              }}
            />
            <View style={[styles.searchLeftIcon, { left: searchSize(27) }]} pointerEvents="none">
              <Icon name="search-2" color={theme['c-font-label']} rawSize={searchSize(15)} />
            </View>
            <TouchableOpacity onPress={handleCloseSearch} style={styles.searchCancelBtn}>
              <Text color={theme['c-button-font']} size={13}>
                {t('list_select_cancel')}
              </Text>
            </TouchableOpacity>
          </View>
        ) : hideTabBar ? null : (
          <View style={styles.tabsRow}>
            <View
              style={[
                styles.pillShell,
                {
                  backgroundColor: surface.surface,
                  borderColor: surface.border,
                  borderWidth: StyleSheet.hairlineWidth,
                },
              ]}
            >
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                bounces={false}
                style={styles.pillScroll}
                contentContainerStyle={styles.pillRow}
              >
                {TABS.map((tab) => (
                  <TabButton
                    key={tab.id}
                    label={t(tab.key)}
                    active={activeTab === tab.id}
                    onPress={() => setActiveTab(tab.id)}
                  />
                ))}
              </ScrollView>
            </View>
          </View>
        )}
        {sortMenuVisible ? (
          <>
            <TouchableOpacity style={styles.panelMask} onPress={() => setSortMenuVisible(false)} />
            <View
              style={[
                styles.panel,

                {
                  backgroundColor: theme['c-music-bar'] || theme['c-page-base'],
                  borderColor: theme['c-surface-border'],
                  top: toolsTarget === 'header' ? pageTopBarHeight() + statusBarHeight + 4 : 38,
                },
              ]}
            >
              <ScrollView
                style={{ flex: 1 }}
                contentContainerStyle={{ paddingVertical: 6 }}
                showsVerticalScrollIndicator={false}
                bounces={false}
              >
                {renderSortMenu()}
              </ScrollView>
            </View>
          </>
        ) : null}
        {prefsReady ? (
          <>
            {activeTab === 'main' ? <MainTab songs={songs} /> : null}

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
                sortOrder={sortOrder}
                refreshing={refreshing}
                onRefresh={() => void handleRefresh()}
              />
            ) : null}
            {activeTab === 'albums' ? (
              <AlbumsTab
                songs={songs}
                viewMode={albumsViewMode}
                sortOrder={sortOrder}
                sortType={albumsSortType}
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
                sortType={artistsSortType}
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
  toolRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 4,
  },
  toolBarWrap: {
    flex: 1,
    flexDirection: 'row',
    justifyContent: 'flex-end',
    alignItems: 'center',
  },
  toolBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  toolBtn: {
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  toolBtnDisabled: {
    opacity: 0.45,
  },
  toolBtnInner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 1,
  },
  toolGlyph: {
    lineHeight: 18,
    fontWeight: '700',
  },
  toolGlyphSmall: {
    lineHeight: 12,
    fontWeight: '700',
  },
  navIconSlot: {
    width: 32,
    justifyContent: 'center',
    alignItems: 'center',
  },
  tabsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  pillShell: {
    flexGrow: 0,
    flexShrink: 1,
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 20,
    padding: 3,
    overflow: 'hidden',
  },
  pillScroll: {
    flexGrow: 0,
    flexShrink: 1,
  },
  pillRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  tabPill: {
    height: 34,
    borderRadius: 999,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 12,
  },
  searchRow: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    paddingLeft: 16,
    paddingRight: 12,
    paddingTop: 10,
    paddingBottom: 10,
    position: 'relative',
  },
  searchInput: {
    flex: 1,
    paddingTop: 0,
    paddingBottom: 0,
  },
  searchLeftIcon: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    justifyContent: 'center',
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
    right: 8,
    zIndex: 91,
    width: 220,
    maxHeight: '75%',
    borderRadius: 8,

    overflow: 'hidden',
  },
  panelItem: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    paddingVertical: 10,
    gap: 8,
  },
  panelItemIcon: {
    width: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  panelGlyph: {
    lineHeight: 16,
    fontWeight: '700',
  },
  panelDivider: {
    height: StyleSheet.hairlineWidth,
    marginHorizontal: 12,
    marginVertical: 4,
    backgroundColor: 'rgba(128,128,128,0.35)',
  },
  panelItemText: {
    flex: 1,
  },
})
