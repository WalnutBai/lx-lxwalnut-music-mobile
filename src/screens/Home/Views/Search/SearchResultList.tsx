import { forwardRef, useImperativeHandle, useRef, useState, useCallback, useEffect } from 'react'
import {
  FlatList,
  RefreshControl,
  View,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from 'react-native'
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
    const loadingRef = useRef(false)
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

    useEffect(() => {
      return () => {
        requestIdRef.current++
      }
    }, [])

    const handleLoad = useCallback(
      (text: string, page: number, isRefresh = false) => {
        if (loadingRef.current || (!isRefresh && !searchInfoRef.current.hasMore)) return
        loadingRef.current = true
        const requestId = ++requestIdRef.current
        setLoading(true)

        if (source !== 'wy' && source !== 'tx' && source !== 'kg') {
          toast(
            searchType === 'mv'
              ? '当前音源平台暂不支持 MV 搜索'
              : '当前音源平台暂不支持歌手/专辑搜索'
          )
          loadingRef.current = false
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
          loadingRef.current = false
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
            console.error(
              `[SEARCH][aggregate] failed type=${searchType} source=${source} keyword="${text}" page=${page} name=${
                (error as any)?.name
              } message=${(error as any)?.message} stack=${(error as any)?.stack}`,
              error instanceof Error ? error.message : error
            )
          })
          .finally(() => {
            if (requestId !== requestIdRef.current) return
            loadingRef.current = false
            setLoading(false)
          })
      },
      [searchType, source]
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

    /*
      Search results deliberately show NO follow / subscribe heart (2026-11-05 user
      requirement). `SingerListItem`'s `showFollowButton` and `AlbumListItem`'s
      `showSubscribeButton` default to false and are only passed as true by the
      "followed artists" / "subscribed albums" lists. Left unset here on purpose, so
      nobody copies those two call sites and brings the heart back.
    */
    const renderItem = ({ item }: { item: SearchItem }) => (
      <View style={{ width: isHorizontalMode ? '50%' : '100%' }}>
        {searchType === 'singer' ? (
          <SingerListItem artist={item} />
        ) : searchType === 'album' ? (
          <AlbumListItem item={item} />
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
