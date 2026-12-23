import { useRef, useImperativeHandle, forwardRef, useState, useEffect, useCallback } from 'react'
import SearchTipList, {
  type SearchTipListProps as _SearchTipListProps,
  type SearchTipListType as _SearchTipListType,
} from '@/components/SearchTipList'
import Button from '@/components/common/Button'
import { createStyle } from '@/utils/tools'
import Text from '@/components/common/Text'
import { scaleSizeH } from '@/utils/pixelRatio'
import musicSdk from '@/utils/musicSdk'
import { debounce } from '@/utils'

export const ITEM_HEIGHT = scaleSizeH(44)

interface TipSearchModule {
  tipSearch?: {
    search: (keyword: string) => Promise<string[]>
  }
}

export interface SearchTipType {
  search: (keyword: string) => void
  hide: () => void
}

interface SearchTipProps {
  source: string
  onSearch: (keyword: string) => void
  inset?: number
}

const SearchTip = forwardRef<SearchTipType, SearchTipProps>(({ source, onSearch, inset }, ref) => {
  const searchTipListRef = useRef<_SearchTipListType<string>>(null)
  const [visible, setVisible] = useState(false)
  const visibleListRef = useRef(false)
  const mountedRef = useRef(false)
  const sourceRef = useRef(source)
  const lastKeywordRef = useRef('')
  const requestIdRef = useRef(0)
  const firstRenderRef = useRef(true)
  sourceRef.current = source

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
    }
  }, [])

  const requestTip = useCallback(
    debounce((keyword: string, requestId: number) => {
      const showList = (list: string[]) => {
        if (!mountedRef.current) return
        if (requestIdRef.current !== requestId) return
        if (!visibleListRef.current) return
        searchTipListRef.current?.setList(Array.isArray(list) ? list : [])
      }

      const currentSdk = musicSdk[sourceRef.current as keyof typeof musicSdk] as
        | TipSearchModule
        | undefined
      const currentTipSearch = currentSdk?.tipSearch

      const fallbackToCurrent = () => {
        if (
          sourceRef.current === 'kw' ||
          !currentTipSearch ||
          typeof currentTipSearch.search !== 'function'
        ) {
          showList([])
          return
        }
        void currentTipSearch
          .search(keyword)
          .then(showList)
          .catch(() => showList([]))
      }

      const kwSdk = musicSdk.kw as TipSearchModule | undefined
      const kwTipSearch = kwSdk?.tipSearch
      if (!kwTipSearch || typeof kwTipSearch.search !== 'function') {
        fallbackToCurrent()
        return
      }
      void kwTipSearch
        .search(keyword)
        .then((list) => {
          if (Array.isArray(list) && list.length) showList(list)
          else fallbackToCurrent()
        })
        .catch(fallbackToCurrent)
    }, 200),
    []
  )

  const applySearch = (keyword: string) => {
    if (!keyword) {
      searchTipListRef.current?.setList([])
      return
    }
    lastKeywordRef.current = keyword
    const requestId = ++requestIdRef.current
    requestTip(keyword, requestId)
  }

  useEffect(() => {
    if (firstRenderRef.current) {
      firstRenderRef.current = false
      return
    }
    searchTipListRef.current?.setList([])
    const keyword = lastKeywordRef.current
    if (!keyword || !visibleListRef.current) return
    const requestId = ++requestIdRef.current
    requestTip(keyword, requestId)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [source])

  const handlePressBg = () => {
    visibleListRef.current = false
    lastKeywordRef.current = ''
    requestIdRef.current++
    searchTipListRef.current?.setList([])
  }

  const handleHidden = useCallback(() => {
    setVisible(false)
    visibleListRef.current = false
    lastKeywordRef.current = ''
    requestIdRef.current++
  }, [])

  useImperativeHandle(
    ref,
    () => ({
      search(keyword) {
        visibleListRef.current = true
        if (!visible) {
          setVisible(true)
          requestAnimationFrame(() => {
            applySearch(keyword)
          })
        } else {
          applySearch(keyword)
        }
      },
      hide: handlePressBg,
    }),
    [visible]
  )

  const pickKeyword = (suggestion: string) => {
    const separator = suggestion.indexOf(' - ')
    return separator > 0 ? suggestion.slice(0, separator).trim() : suggestion
  }

  const renderItem: _SearchTipListProps<string>['renderItem'] = ({ item }) => (
    <Button style={styles.item} onPress={() => onSearch(pickKeyword(item))}>
      <Text numberOfLines={1}>{item}</Text>
    </Button>
  )
  const getkey: _SearchTipListProps<string>['keyExtractor'] = (_item, index) => String(index)
  const getItemLayout: _SearchTipListProps<string>['getItemLayout'] = (_data, index) => ({
    length: ITEM_HEIGHT,
    offset: ITEM_HEIGHT * index,
    index,
  })

  return visible ? (
    <SearchTipList
      ref={searchTipListRef}
      renderItem={renderItem}
      onPressBg={handlePressBg}
      onHidden={handleHidden}
      keyExtractor={getkey}
      getItemLayout={getItemLayout}
      itemHeight={ITEM_HEIGHT}
      inset={inset}
    />
  ) : null
})

SearchTip.displayName = 'SearchTip'

export default SearchTip

const styles = createStyle({
  item: {
    height: ITEM_HEIGHT,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
  },
})
