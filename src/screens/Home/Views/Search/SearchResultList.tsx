import { forwardRef, useImperativeHandle, useRef, useState, useCallback, useEffect } from 'react'
import { FlatList, RefreshControl, View, type NativeScrollEvent, type NativeSyntheticEvent } from 'react-native'
import wyMusicSearch from '@/utils/musicSdk/wy/musicSearch'
import txMusicSearch from '@/utils/musicSdk/tx/musicSearch'
import kgMusicSearch from '@/utils/musicSdk/kg/musicSearch'
import { useTheme } from '@/store/theme/hook'
import SingerListItem from '../FollowedArtists/ListItem'
import AlbumListItem from '../../Views/SubscribedAlbums/ListItem'
import MvListItem from './MvListItem'
import { log } from '@/utils/log'
import { toast } from '@/utils/tools'
import { useHorizontalMode } from '@/utils/hooks'
import { useBottomPlayerSafePadding } from '@/hooks/useBottomPlayerSafePadding'

interface SearchResultListProps {
  searchType: 'singer' | 'album' | 'mv'
  source: string
  /** 双 Dock 折叠用（2026-10-30）：由 `Search/List.tsx` 透传，本组件没有自己的 onScroll */
  onScroll?: (event: NativeSyntheticEvent<NativeScrollEvent>) => void
}

interface SearchResultListHandle {
  loadList: (text: string) => void
}

type SearchItem =
  | LX.SingerSearchResult['list'][number]
  | LX.AlbumSearchResult['list'][number]
  | LX.MvSearchResult['list'][number]

type SearchResult = LX.SingerSearchResult | LX.AlbumSearchResult | LX.MvSearchResult

export default forwardRef<SearchResultListHandle, SearchResultListProps>(
  ({ searchType, source, onScroll }, ref) => {
    const flatListRef = useRef<FlatList<SearchItem>>(null)
    const [list, setList] = useState<SearchItem[]>([])
    const [loading, setLoading] = useState(false)
    const searchInfoRef = useRef({ text: '', page: 1, hasMore: true })
    const searchTypeRef = useRef(searchType)
    const requestIdRef = useRef(0)
    const theme = useTheme()
    const isHorizontalMode = useHorizontalMode()
    const columnCount = isHorizontalMode ? 2 : 1
    const bottomSafePadding = useBottomPlayerSafePadding()

    useEffect(() => {
      searchTypeRef.current = searchType
      requestIdRef.current++
    }, [searchType, source])

    useEffect(() => {
      setList([])
      searchInfoRef.current.page = 1
      searchInfoRef.current.hasMore = true
    }, [searchType, source])

    const handleLoad = useCallback(
      (text: string, page: number, isRefresh = false) => {
        if (loading || (!isRefresh && !searchInfoRef.current.hasMore)) return
        const requestId = ++requestIdRef.current
        setLoading(true)

        if (source !== 'wy' && source !== 'tx' && source !== 'kg') {
          toast(
            searchType === 'mv'
              ? '当前音源平台暂不支持 MV 搜索'
              : '当前音源平台暂不支持歌手/专辑搜索'
          )
          setLoading(false)
          setList([])
          searchInfoRef.current.hasMore = false
          return
        }

        const musicSearch =
          source === 'tx' ? txMusicSearch : source === 'kg' ? kgMusicSearch : wyMusicSearch
        let searchPromise: Promise<SearchResult> | undefined
        if (searchType === 'singer') {
          searchPromise = musicSearch.searchSinger(text, page)
        } else if (searchType === 'album') {
          searchPromise = musicSearch.searchAlbum(text, page)
        } else {
          searchPromise = musicSearch.searchMv?.(text, page)
        }

        if (!searchPromise) {
          toast('当前音源平台暂不支持 MV 搜索')
          setLoading(false)
          setList([])
          searchInfoRef.current.hasMore = false
          return
        }

        searchPromise
          .then((result) => {
            if (requestId !== requestIdRef.current || searchTypeRef.current !== searchType) return
            setList((currentList) => (isRefresh ? result.list : [...currentList, ...result.list]))
            searchInfoRef.current.page = page + 1
            searchInfoRef.current.hasMore = result.list.length > 0 && page < (result.allPage ?? 0)
          })
          .catch((error: unknown) => {
            if (requestId !== requestIdRef.current || searchTypeRef.current !== searchType) return
            log.error(
              `SEARCH request_failed keyword="${text}" source=${source} page=${page} type=${searchType} reason=${error instanceof Error ? error.message : 'unknown'}`
            )
            // 不受日志开关门控（log.error 默认被 common.isEnableLog 挡掉），完整打错误 + 堆栈
            console.error(
              `[搜索结果聚合 ✗] 失败 类型=${searchType} 源=${source} 关键词="${text}" page=${page}：name=${
                (error as any)?.name
              } message=${(error as any)?.message} stack=${(error as any)?.stack}`,
              error instanceof Error ? error.message : error
            )
          })
          .finally(() => {
            if (requestId === requestIdRef.current) setLoading(false)
          })
      },
      [loading, searchType, source]
    )

    useImperativeHandle(
      ref,
      () => ({
        loadList(text: string) {
          searchInfoRef.current = { text, page: 1, hasMore: true }
          handleLoad(text, 1, true)
        },
      }),
      [handleLoad]
    )

    const renderItem = ({ item }: { item: SearchItem }) => (
      <View style={{ width: isHorizontalMode ? '50%' : '100%' }}>
        {searchType === 'singer' ? (
          <SingerListItem artist={item} showFollowButton={true} />
        ) : searchType === 'album' ? (
          <AlbumListItem item={item} showSubscribeButton={true} />
        ) : (
          <MvListItem item={item} />
        )}
      </View>
    )

    return (
      <FlatList
        key={`search_${searchType}_${columnCount}`}
        ref={flatListRef}
        data={list}
        renderItem={renderItem}
        numColumns={columnCount}
        keyExtractor={(item) => String(item.id)}
        contentContainerStyle={{ paddingBottom: bottomSafePadding }}
        onEndReached={() => handleLoad(searchInfoRef.current.text, searchInfoRef.current.page)}
        onEndReachedThreshold={0.5}
        onScroll={onScroll}
        scrollEventThrottle={16}
        refreshControl={
          <RefreshControl
            colors={[theme['c-primary']]}
            refreshing={loading && searchInfoRef.current.page === 1}
            onRefresh={() => handleLoad(searchInfoRef.current.text, 1, true)}
          />
        }
      />
    )
  }
)
