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
import { COMPONENT_IDS } from '@/config/constant.ts'
import { useSettingValue } from '@/store/setting/hook'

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
  const filteredMusicSources = useMemo(
    () => searchMusicState.sources.filter((s) => enabledSources[s] !== false),
    [enabledSources]
  )
  const filteredSonglistSources = useMemo(
    () => searchSonglistState.sources.filter((s) => enabledSources[s] !== false),
    [enabledSources]
  )

  const filteredMusicSourcesRef = useRef(filteredMusicSources)
  filteredMusicSourcesRef.current = filteredMusicSources
  const filteredSonglistSourcesRef = useRef(filteredSonglistSources)
  filteredSonglistSourcesRef.current = filteredSonglistSources

  useEffect(() => {
    const sources =
      searchInfo.current.searchType === 'songlist'
        ? filteredSonglistSourcesRef.current
        : filteredMusicSourcesRef.current
    if (sources.length > 0 && searchInfo.current.source) {
      headerBarRef.current?.setSourceList(sources, searchInfo.current.source)
    }
  }, [filteredMusicSources, filteredSonglistSources])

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

  useEffect(() => {
    if (!selectedList) {
      setHeaderKey(Date.now())
      if (searchState.searchText) {
        listRef.current?.loadList(
          searchState.searchText,
          searchInfo.current.source,
          searchInfo.current.searchType
        )
      }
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
      searchInfo.current.source = info.source
      searchInfo.current.searchType = info.type
      switch (info.type) {
        case 'music':
        case 'singer':
        case 'album':
        case 'mv':
          headerBarRef.current?.setSourceList(filteredMusicSources, info.source)
          break
        case 'songlist':
          headerBarRef.current?.setSourceList(filteredSonglistSources, info.source)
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
  }, [headerKey])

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
    setSelectedList(item)
  }, [])

  return (
    <View style={styles.container}>
      {!selectedList && (
        <HeaderBar
          key={headerKey}
          ref={headerBarRef}
          onSourceChange={handleSourceChange}
          onTipSearch={handleTipSearch}
          onSearch={handleSearch}
          onHideTipList={handleHideTipList}
          onShowTipList={handleShowTipList}
        />
      )}
      <View style={styles.content} onLayout={handleLayout}>
        {selectedList ? (
          <SonglistDetail
            componentId={commonState.componentIds.find((c) => c.name === COMPONENT_IDS.home)?.id}
            info={selectedList}
            onBack={() => setSelectedList(null)}
          />
        ) : null}
        {/* ⚠️ 与歌单界面（SongList/Content）同款：打开详情时列表保持挂载（仅视觉隐藏）。
            之前 selectedList ? Detail : List 的写法会在返回时整个卸载重建列表，
            分页数据虽可从 store 恢复，但滚动位置会丢（表现为返回瞬间跳回顶部）。 */}
        <View
          pointerEvents={selectedList ? 'none' : 'auto'}
          style={[styles.listContent, selectedList ? styles.hidden : null]}
        >
          <TipList ref={searchTipListRef} onSearch={handleSearch} />
          <List ref={listRef} onSearch={handleSearch} onOpenDetail={handleOpenDetail} />
        </View>
      </View>
    </View>
  )
}

const styles = createStyle({
  container: {
    width: '100%',
    flex: 1,
  },
  content: {
    flex: 1,
  },
  listContent: {
    flex: 1,
  },
  hidden: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    opacity: 0,
  },
})
