import { useRef, useEffect, useState, useCallback, useMemo } from 'react'
import { InteractionManager } from 'react-native'
import { type LayoutChangeEvent, View, BackHandler } from 'react-native'
import HeaderBar, { type HeaderBarProps, type HeaderBarType } from './HeaderBar'
import searchState, { type SearchType } from '@/store/search/state'
import commonState from '@/store/common/state'
import searchMusicState from '@/store/search/music/state'
import searchSonglistState, { type ListInfoItem } from '@/store/search/songlist/state'
import { getSearchSetting, saveSearchSetting } from '@/utils/data'
import { consumePendingAction } from '@/core/pendingAction'
import { createStyle, toast } from '@/utils/tools'
import TipList, { type TipListType } from './TipList'
import List, { type ListType } from './List'
import { addHistoryWord, setSearchText as setSearchState } from '@/core/search/search'
import SonglistDetail from '../../../SonglistDetail'
import { COMPONENT_IDS, LIST_IDS } from '@/config/constant.ts'
import { useSettingValue } from '@/store/setting/hook'
import { log } from '@/utils/log'
import playerState from '@/store/player/state'
import listState from '@/store/list/state'

interface SearchInfo {
  temp_source: LX.OnlineSource
  source: LX.OnlineSource | 'all'
  searchType: 'music' | 'songlist' | 'singer' | 'album' | 'mv'
}

export default () => {
  const headerBarRef = useRef<HeaderBarType>(null)
  const searchTipListRef = useRef<TipListType>(null)
  const listRef = useRef<ListType>(null)
  const layoutHeightRef = useRef<number>(0)
  const searchInfo = useRef<SearchInfo>({ temp_source: 'kw', source: 'kw', searchType: 'music' })
  const timeoutRef = useRef<NodeJS.Timeout | null>(null)
  const [selectedList, setSelectedList] = useState<ListInfoItem | null>(null)
  const selectedListRef = useRef(selectedList)
  selectedListRef.current = selectedList

  const enabledSources = useSettingValue('search.enabledSources')
  const isQishuiEnabled = useSettingValue('debug.enableQishui')
  const filteredMusicSources = useMemo(
    () =>
      searchMusicState.sources.filter(
        (source) => enabledSources[source] !== false && (source !== 'qs' || isQishuiEnabled)
      ),
    [enabledSources, isQishuiEnabled]
  )
  const filteredSonglistSources = useMemo(
    () =>
      searchSonglistState.sources.filter(
        (source) => enabledSources[source] !== false && (source !== 'qs' || isQishuiEnabled)
      ),
    [enabledSources, isQishuiEnabled]
  )

  const filteredMusicSourcesRef = useRef(filteredMusicSources)
  filteredMusicSourcesRef.current = filteredMusicSources
  const filteredSonglistSourcesRef = useRef(filteredSonglistSources)
  filteredSonglistSourcesRef.current = filteredSonglistSources

  useEffect(() => {
    const sources =
      searchInfo.current.searchType === 'songlist' ? filteredSonglistSources : filteredMusicSources
    if (sources.length === 0) return
    if (searchInfo.current.source === 'qs' && !isQishuiEnabled) {
      searchMusicState.listInfos.qs!.list = []
      searchMusicState.listInfos.qs!.page = 0
      searchMusicState.listInfos.qs!.maxPage = 0
      searchSonglistState.listInfos.qs!.list = []
      searchSonglistState.listInfos.qs!.page = 0
      searchSonglistState.listInfos.qs!.maxPage = 0
      searchMusicState.listInfos.all.list = searchMusicState.listInfos.all.list.filter((item) => item.source !== 'qs')
      searchSonglistState.listInfos.all.list = searchSonglistState.listInfos.all.list.filter((item) => item.source !== 'qs')
      const nextSource = sources.find((source) => source !== 'all') ?? 'all'
      searchInfo.current.source = nextSource
      void saveSearchSetting({ source: nextSource })
      headerBarRef.current?.setSourceList(sources, nextSource)
      if (searchState.searchText) {
        listRef.current?.loadList(searchState.searchText, nextSource, searchInfo.current.searchType)
      }
      return
    }
    if (searchInfo.current.source) headerBarRef.current?.setSourceList(sources, searchInfo.current.source)
  }, [filteredMusicSources, filteredSonglistSources, isQishuiEnabled])

  const [headerKey, setHeaderKey] = useState(Date.now())

  useEffect(() => {
    const onBackPress = () => {
      if (selectedListRef.current) {
        const lastScreen = commonState.componentIds[commonState.componentIds.length - 1]

        if (lastScreen && lastScreen.name !== COMPONENT_IDS.home) {
          return false
        }

        setSelectedList(null)
        return true
      }
      return false
    }

    const subscription = BackHandler.addEventListener('hardwareBackPress', onBackPress)

    return () => subscription.remove()
  }, [])

  // ⚠️ 返回详情时不再重新加载：列表与头部全程保持挂载，数据/滚动位置原样保留
  // （此前这里 setHeaderKey 重建头部 + loadList 重载数据，返回瞬间整页抽搐、位置错乱）
  useEffect(() => {
    if (!selectedList) {
      log.info('[搜索][歌单]返回列表（保持挂载，不重载）', { searchText: searchState.searchText })
    }
  }, [selectedList])

  const handleSearch: HeaderBarProps['onSearch'] = useCallback((text) => {
    handleHideTipList()
    setSelectedList(null)
    setSearchState(text)
    searchTipListRef.current?.search(text, layoutHeightRef.current)
    headerBarRef.current?.setText(text)
    headerBarRef.current?.blur()
    void addHistoryWord(text)
    listRef.current?.loadList(text, searchInfo.current.source, searchInfo.current.searchType)
  }, [])

  useEffect(() => {
    void getSearchSetting().then((info) => {
      searchInfo.current.temp_source = info.temp_source
      searchInfo.current.source =
        !isQishuiEnabled && info.source === 'qs'
          ? (filteredMusicSourcesRef.current.find((item) => item !== 'all') ?? 'all')
          : info.source
      searchInfo.current.searchType = info.type
      switch (info.type) {
        case 'music':
        case 'singer':
        case 'album':
        case 'mv':
          headerBarRef.current?.setSourceList(filteredMusicSources, searchInfo.current.source)
          break
        case 'songlist':
          headerBarRef.current?.setSourceList(filteredSonglistSources, searchInfo.current.source)
          break
      }
      headerBarRef.current?.setText(searchState.searchText)
      listRef.current?.loadList(
        searchState.searchText,
        searchInfo.current.source,
        searchInfo.current.searchType
      )
    })

    const handleTypeChange = (type: SearchType) => {
      setSelectedList(null)
      searchInfo.current.searchType = type
      void saveSearchSetting({ type })
      if (searchState.searchText) {
        listRef.current?.loadList(searchState.searchText, searchInfo.current.source, type)
      }
    }
    global.app_event.on('searchTypeChanged', handleTypeChange)

    const handleSearchDeepLink = async (keyword: string, source: string, type: string) => {
      const info = await getSearchSetting()
      searchInfo.current.source = (source || info.source) as LX.OnlineSource
      if (searchInfo.current.source === 'qs' && !isQishuiEnabled) {
        searchInfo.current.source =
          filteredMusicSourcesRef.current.find((item) => item !== 'all') ?? 'all'
      }
      searchInfo.current.searchType = (type || info.type) as SearchType
      if (type) {
        global.app_event.searchTypeChanged(searchInfo.current.searchType)
      }
      if (source) {
        switch (searchInfo.current.searchType) {
          case 'music':
          case 'singer':
          case 'album':
          case 'mv':
            headerBarRef.current?.setSourceList(filteredMusicSources, searchInfo.current.source)
            break
          case 'songlist':
            headerBarRef.current?.setSourceList(filteredSonglistSources, searchInfo.current.source)
            break
        }
      }
      if (keyword) {
        listRef.current?.loadList(keyword, searchInfo.current.source, searchInfo.current.searchType)
      }
      setTimeout(() => headerBarRef.current?.focus(), 300)
    }
    global.app_event.on('searchDeepLink', handleSearchDeepLink)

    return () => {
      global.app_event.off('searchTypeChanged', handleTypeChange)
      global.app_event.off('searchDeepLink', handleSearchDeepLink)
    }
  }, [headerKey, isQishuiEnabled, filteredMusicSources, filteredSonglistSources])

  useEffect(() => {
    // 长按播放器定位：当前歌曲来自搜索结果时，确保搜索页停在「歌曲」类型，
    // 具体的滚动由 MusicList 在列表数据到达后完成。
    const handleJumpPosition = () => {
      let listId = playerState.playMusicInfo.listId
      if (listId === LIST_IDS.TEMP) listId = listState.tempListMeta.id
      if (!listId || !listId.startsWith('search__')) return
      if (searchInfo.current.searchType !== 'music') {
        global.app_event.searchTypeChanged('music')
      }
    }
    global.app_event.on('jumpListPosition', handleJumpPosition)
    return () => {
      global.app_event.off('jumpListPosition', handleJumpPosition)
    }
  }, [])

  useEffect(() => {
    const handleNavChange = async (id: string) => {
      if (id === 'nav_search') {
        const info = await getSearchSetting()
        searchInfo.current.source = info.source
        searchInfo.current.searchType = info.type
        headerBarRef.current?.setText(searchState.searchText)
        const sources =
          info.type === 'songlist'
            ? filteredSonglistSourcesRef.current
            : filteredMusicSourcesRef.current
        headerBarRef.current?.setSourceList(sources, info.source)
        if (searchState.searchText) {
          listRef.current?.loadList(searchState.searchText, info.source, info.type)
        }
        if (consumePendingAction('searchFocus')) {
          InteractionManager.runAfterInteractions(() => {
            headerBarRef.current?.focus()
          })
        }
      }
    }
    global.state_event.on('navActiveIdUpdated', handleNavChange)

    if (consumePendingAction('searchFocus')) {
      InteractionManager.runAfterInteractions(() => {
        headerBarRef.current?.focus()
      })
    }

    return () => {
      global.state_event.off('navActiveIdUpdated', handleNavChange)
    }
  }, [])

  const handleLayout = (e: LayoutChangeEvent) => {
    layoutHeightRef.current = e.nativeEvent.layout.height
  }
  const handleSourceChange: HeaderBarProps['onSourceChange'] = (source) => {
    if (source === 'qs' && !isQishuiEnabled) return
    setSelectedList(null)
    searchInfo.current.source = source
    void saveSearchSetting({ source })
    if (searchState.searchText) {
      listRef.current?.loadList(searchState.searchText, source, searchInfo.current.searchType)
    }
  }

  const handleTipSearch: HeaderBarProps['onTipSearch'] = (text) => {
    setTimeout(() => {
      searchTipListRef.current?.search(text, layoutHeightRef.current)
    }, 500)
  }
  const handleHideTipList = () => {
    if (timeoutRef.current) {
      clearTimeout(timeoutRef.current)
      timeoutRef.current = null
    }
    searchTipListRef.current?.hide()
  }
  const handleShowTipList: HeaderBarProps['onShowTipList'] = () => {
    if (timeoutRef.current) clearTimeout(timeoutRef.current)
    timeoutRef.current = setTimeout(() => {
      searchTipListRef.current?.show(layoutHeightRef.current)
    }, 500)
  }

  const handleOpenDetail = useCallback((item: ListInfoItem) => {
    log.info('[搜索][歌单]打开详情（列表保持挂载）', { id: item.id, name: item.name })
    setSelectedList(item)
  }, [])

  return (
    <View style={styles.container}>
      {/* ⚠️ 头部与列表全程保持挂载：详情以全屏覆盖层盖在页面之上（absolute）。
          打开详情时页面仅改透明度（opacity:0）——⚠️ 只用 opacity、绝不能切 position/布局，
          布局零变化则 FlatList 不重建、滚动位置原生保留；
          详情覆盖层保持透明底，透出全局背景图（详情页本就是透明底设计） */}
      <View
        pointerEvents={selectedList ? 'none' : 'auto'}
        style={selectedList ? styles.pageHidden : styles.pageContent}
      >
        <HeaderBar
          key={headerKey}
          ref={headerBarRef}
          onSourceChange={handleSourceChange}
          onTipSearch={handleTipSearch}
          onSearch={handleSearch}
          onHideTipList={handleHideTipList}
          onShowTipList={handleShowTipList}
        />
        <View style={styles.content} onLayout={handleLayout}>
          <TipList ref={searchTipListRef} onSearch={handleSearch} />
          <List ref={listRef} onSearch={handleSearch} onOpenDetail={handleOpenDetail} />
        </View>
      </View>
      {selectedList ? (
        <View style={styles.detailHost}>
          <SonglistDetail
            componentId={commonState.componentIds.find((c) => c.name === COMPONENT_IDS.home)?.id}
            info={selectedList}
            onBack={() => {
              log.info('[搜索][歌单]返回列表')
              setSelectedList(null)
            }}
          />
        </View>
      ) : null}
    </View>
  )
}

const styles = createStyle({
  container: {
    position: 'relative',
    width: '100%',
    flex: 1,
  },
  pageContent: {
    flex: 1,
  },
  // 仅透明度变化：不触发任何布局重算（此前 absolute+opacity 的布局切换会导致
  // FlatList 按列数重建、滚动归零——就是「整页抽搐」的来源）
  pageHidden: {
    flex: 1,
    opacity: 0,
  },
  content: {
    flex: 1,
  },
  detailHost: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    zIndex: 2,
  },
})
