import {
  useMemo,
  useRef,
  useState,
  useCallback,
  forwardRef,
  useImperativeHandle,
  useEffect,
  createElement,
  isValidElement,
  type ComponentType,
} from 'react'
import {
  FlatList,
  type FlatListProps,
  Keyboard,
  RefreshControl,
  StyleSheet,
  View,
  type LayoutChangeEvent,
  type StyleProp,
  type ViewStyle,
} from 'react-native'
import ListItem, { ITEM_HEIGHT } from './ListItem'
import { createStyle, getRowInfo, type RowInfoType } from '@/utils/tools'
import type { Position } from './ListMenu'
import { useTheme } from '@/store/theme/hook'
import RowCard, { ROW_CARD } from '@/components/common/RowCard'

import { useWindowSize } from '@/utils/hooks'
import { getPageScale } from '@/utils/pixelRatio'
import { useFontSize } from '@/store/common/hook'
import { LIST_ITEM_HEIGHT } from '@/config/constant'
import { SELECTION_BAR_HEIGHT } from '@/components/Selection/SelectionBar'
import { useI18n } from '@/lang'
import Text from '@/components/common/Text'
import { handlePlay } from './listAction'
import { useBottomPlayerSafePadding } from '@/hooks/useBottomPlayerSafePadding'

let onlineListInstanceCounter = 0

/** Long-press locate: let the header stop resizing before the list is scrolled into place. */
const LOCATE_SETTLE_MS = 160
const LOCATE_MAX_ATTEMPTS = 10
const LOCATE_MAX_WAIT = 1600

type FlatListType = FlatListProps<LX.Music.MusicInfoOnline>
export type { RowInfoType }

export interface ListProps {
  onShowMenu: (musicInfo: LX.Music.MusicInfoOnline, index: number, position: Position) => void
  selectionMode?: boolean
  selectedIds?: Set<string>
  onToggleSelection?: (item: LX.Music.MusicInfoOnline, index: number) => void
  onEnterSelection?: (item: LX.Music.MusicInfoOnline, index: number) => void
  onRefresh: () => void
  onLoadMore: () => void
  onPlayList?: (index: number) => void
  progressViewOffset?: number
  ListHeaderComponent?: FlatListType['ListEmptyComponent']
  ListFooterComponent?: FlatListType['ListFooterComponent']
  onScroll?: FlatListType['onScroll']
  checkHomePagerIdle: boolean
  rowType?: RowInfoType
  playListOnPress?: boolean
  playingId?: string | null
  listId?: string
  onLike?: (item: LX.Music.MusicInfoOnline) => void
  favoriteRowsSource?: 'wy' | 'tx' | 'kg'
  /** Playlist identity, used for long-press locating only (`listId` may be a UI sentinel
   *  such as `search` / `album`) */
  locateListId?: string
  onListUpdate?: (list: LX.Music.MusicInfoOnline[]) => void
  variant?: 'default' | 'card'
  showIndex?: boolean
  cardStyle?: StyleProp<ViewStyle>
}

const CARD_ROW_GAP = 7

export interface ListType {
  setList: (list: LX.Music.MusicInfoOnline[], isAppend: boolean, showSource: boolean) => void
  getList: () => LX.Music.MusicInfoOnline[]
  setStatus: (val: Status) => void
  deferAutoLoadMore: () => void
  scrollToInfo: (info: LX.Music.MusicInfoOnline) => void
  scrollToTop: (animated?: boolean) => void
}

export type Status = 'loading' | 'refreshing' | 'end' | 'error' | 'idle'

const List = forwardRef<ListType, ListProps>(
  (
    {
      onShowMenu,
      selectionMode = false,
      selectedIds,
      onToggleSelection,
      onEnterSelection,
      onRefresh,
      listId,
      onLike,
      favoriteRowsSource,
      locateListId,
      onLoadMore,
      onPlayList,
      progressViewOffset,
      ListHeaderComponent,
      ListFooterComponent,
      onScroll,
      checkHomePagerIdle,
      rowType,
      playListOnPress,
      playingId,
      onListUpdate,
      variant = 'default',
      showIndex,
      cardStyle,
    },
    ref
  ) => {
    const theme = useTheme()
    const bottomSafePadding = useBottomPlayerSafePadding()
    const { width: windowW } = useWindowSize()
    const appFontSize = useFontSize()
    const pageScale = getPageScale(windowW)
    const isCard = variant === 'card'
    const rowHeight =
      (pageScale > 1 ? Math.round(LIST_ITEM_HEIGHT * pageScale * appFontSize) : ITEM_HEIGHT) +
      (isCard ? CARD_ROW_GAP : 0)
    const flatListRef = useRef<FlatList>(null)
    const headerHeightRef = useRef(0)
    const viewportHeightRef = useRef(0)
    const layoutChangedAtRef = useRef(0)
    const locateTokenRef = useRef(0)
    const [currentList, setCurrentList] = useState<LX.Music.MusicInfoOnline[]>([])
    const [showSource, setShowSource] = useState(false)
    const [status, setStatus] = useState<Status>('idle')
    const { width: winWidth, height: winHeight } = useWindowSize()
    const rowInfo = useMemo(() => getRowInfo(rowType), [rowType, winWidth, winHeight])
    /*
      In card mode the cell width is already applied by the wrapper below, so the row inside the
      card must fill it. Keeping the column percentage there too shrank the row to a quarter of
      the list width, collapsing the title/singer column to zero in landscape.
    */
    const rowInfoInCard = useMemo(
      () => (isCard ? { ...rowInfo, rowWidth: '100%' as const } : rowInfo),
      [isCard, rowInfo]
    )
    const instanceIdRef = useRef(++onlineListInstanceCounter)

    const deferredLoadMore = useRef<'wait' | 'drag' | null>(null)
    useImperativeHandle(ref, () => ({
      setList(list, isAppend, showSource) {
        setCurrentList(list)
        onListUpdate?.(list)
        setShowSource(showSource)
      },
      getList() {
        return currentList
      },
      setStatus(val) {
        setStatus(val)
      },
      deferAutoLoadMore() {
        deferredLoadMore.current = 'wait'
      },
      scrollToInfo(info) {
        const index = currentList.findIndex((item) => item.id === info.id)
        if (index < 0) return
        const rowIndex = Math.floor(index / (rowInfo.rowNum ?? 1))
        const token = ++locateTokenRef.current
        const startedAt = Date.now()
        const offsetFor = (viewport: number) =>
          Math.max(0, headerHeightRef.current + rowIndex * rowHeight - (viewport - rowHeight) / 2)
        let usedOffset = -1

        /*
          `getItemLayout` cannot know the header length, so FlatList's own scrollToIndex stops
          one header short and the row lands behind the player bar. The scroll also has to wait
          until the header stops resizing: a cover / description that loads afterwards moves
          every row again, which is what made one jump look like two.
        */
        const place = (animated: boolean, attempt: number) => {
          if (locateTokenRef.current !== token) return
          const viewport = viewportHeightRef.current
          const idleFor = Date.now() - layoutChangedAtRef.current
          const stillSettling =
            !viewport || (idleFor < LOCATE_SETTLE_MS && Date.now() - startedAt < LOCATE_MAX_WAIT)
          if (stillSettling && attempt < LOCATE_MAX_ATTEMPTS) {
            setTimeout(() => place(animated, attempt + 1), LOCATE_SETTLE_MS)
            return
          }
          if (!viewport) {
            flatListRef.current?.scrollToIndex({ index: rowIndex, viewPosition: 0.5, animated })
            return
          }
          usedOffset = offsetFor(viewport)
          flatListRef.current?.scrollToOffset({ offset: usedOffset, animated })
        }

        place(true, 0)
        setTimeout(() => {
          if (locateTokenRef.current !== token || usedOffset < 0) return
          const viewport = viewportHeightRef.current
          if (!viewport) return
          const offset = offsetFor(viewport)
          if (Math.abs(offset - usedOffset) < 4) return
          flatListRef.current?.scrollToOffset({ offset, animated: true })
        }, LOCATE_SETTLE_MS * 3)
      },
      scrollToTop(animated = false) {
        flatListRef.current?.scrollToOffset({ offset: 0, animated })
      },
    }))

    useEffect(() => {
      const handleMusicInfoUpdate = (musicInfo: LX.Music.MusicInfo) => {
        setCurrentList((currentList) => {
          const index = currentList.findIndex((item) => item.id === musicInfo.id)
          if (index > -1) {
            const newList = [...currentList]
            newList[index] = musicInfo as LX.Music.MusicInfoOnline
            onListUpdate?.(newList)
            return newList
          }
          return currentList
        })
      }

      global.app_event.on('musicInfoUpdate', handleMusicInfoUpdate)
      return () => {
        global.app_event.off('musicInfoUpdate', handleMusicInfoUpdate)
      }
    }, [])

    // 真实实现存 ref，传给 memo'd ListItem 的 wrapper 引用恒定：
    // 否则这两个函数每次渲染新建，浅比较失效 → 滚动时所有可见项全量重渲染。
    const pressImplRef = useRef<(item: LX.Music.MusicInfoOnline, index: number) => void>(() => {})
    pressImplRef.current = (item, index) => {
      requestAnimationFrame(() => {
        if (checkHomePagerIdle && !global.lx.homePagerIdle) return
        if (selectionMode) {
          onToggleSelection?.(item, index)
        } else {
          if (playListOnPress && onPlayList) {
            onPlayList(index)
          } else {
            handlePlay(currentList[index], locateListId)
          }
        }
      })
    }
    const longPressImplRef = useRef<(item: LX.Music.MusicInfoOnline, index: number) => void>(
      () => {}
    )
    longPressImplRef.current = (item, index) => {
      if (selectionMode) {
        onToggleSelection?.(item, index)
        return
      }
      onEnterSelection?.(item, index)
    }
    const handlePress = useCallback(
      (item: LX.Music.MusicInfoOnline, index: number) => pressImplRef.current(item, index),
      []
    )
    const handleLongPress = useCallback(
      (item: LX.Music.MusicInfoOnline, index: number) => longPressImplRef.current(item, index),
      []
    )

    const handleLoadMore = () => {
      if (status != 'idle' || deferredLoadMore.current === 'wait') return
      deferredLoadMore.current = null
      onLoadMore()
    }

    const renderItem: FlatListType['renderItem'] = ({ item, index }) => {
      const row = (
        <ListItem
          item={item}
          index={index}
          listId={listId}
          onLike={onLike}
          likedInFavorites={favoriteRowsSource === item.source}
          showSource={showSource}
          onPress={handlePress}
          onLongPress={handleLongPress}
          onShowMenu={onShowMenu}
          selectionMode={selectionMode}
          selected={selectedIds?.has(item.id) ?? false}
          playingId={playingId}
          rowInfo={rowInfoInCard}
          showIndex={showIndex}
          height={isCard ? rowHeight - CARD_ROW_GAP : undefined}
        />
      )
      if (!isCard) return row
      return (
        <View
          style={{
            height: rowHeight,
            width: rowInfo.rowWidth,
            paddingHorizontal: ROW_CARD.insetX,
            paddingVertical: ROW_CARD.gap / 2,
          }}
        >
          {}
          <RowCard style={cardStyle}>{row}</RowCard>
        </View>
      )
    }
    const keyCounts = useMemo(() => {
      const counts = new Map<string, number>()
      for (const item of currentList) {
        const key = (item as any).playHistoryId ?? item.id
        counts.set(key, (counts.get(key) ?? 0) + 1)
      }
      return counts
    }, [currentList])
    const getkey: FlatListType['keyExtractor'] = (item, index) => {
      const base = (item as any).playHistoryId ?? item.id
      return (keyCounts.get(base) ?? 0) > 1 ? `${base}_${index}` : base
    }
    const getItemLayout: FlatListType['getItemLayout'] = (data, index) => {
      return { length: rowHeight, offset: rowHeight * index, index }
    }

    const handleHeaderLayout = useCallback((e: LayoutChangeEvent) => {
      headerHeightRef.current = e.nativeEvent.layout.height
      layoutChangedAtRef.current = Date.now()
    }, [])

    const handleListLayout = useCallback((e: LayoutChangeEvent) => {
      viewportHeightRef.current = e.nativeEvent.layout.height
      layoutChangedAtRef.current = Date.now()
    }, [])

    const listHeader = useMemo(() => {
      if (!ListHeaderComponent) return null
      return (
        <View collapsable={false} onLayout={handleHeaderLayout}>
          {isValidElement(ListHeaderComponent)
            ? ListHeaderComponent
            : createElement(ListHeaderComponent as ComponentType)}
        </View>
      )
    }, [ListHeaderComponent, handleHeaderLayout])

    const refreshControl = useMemo(
      () => (
        <RefreshControl
          colors={[theme['c-primary']]}
          refreshing={status == 'refreshing'}
          onRefresh={onRefresh}
        />
      ),
      [status, onRefresh, theme]
    )

    const footerComponent = useMemo(() => {
      if (ListFooterComponent) return ListFooterComponent
      let label: FooterLabel
      switch (status) {
        case 'refreshing':
          return null
        case 'loading':
          label = 'list_loading'
          break
        case 'end':
          label = 'list_end'
          break
        case 'error':
          label = 'list_error'
          break
        case 'idle':
          label = null
          break
      }
      return (
        <View
          style={{
            width: '100%',
            paddingBottom: selectionMode ? SELECTION_BAR_HEIGHT : 0,
          }}
        >
          <Footer label={label} onLoadMore={onLoadMore} />
        </View>
      )
    }, [onLoadMore, status, selectionMode, ListFooterComponent])

    const handleScrollBeginDrag = () => {
      if (deferredLoadMore.current === 'wait') deferredLoadMore.current = 'drag'
      if (listId !== 'search') Keyboard.dismiss()
    }
    const handleScroll: FlatListType['onScroll'] = (event) => {
      onScroll?.(event)
      if (deferredLoadMore.current !== 'drag') return
      const { contentOffset, contentSize, layoutMeasurement } = event.nativeEvent
      if (contentSize.height - contentOffset.y <= layoutMeasurement.height * 1.5) handleLoadMore()
    }

    return (
      <View style={styles.list}>
        <FlatList
          key={`onlinelist_grid_${rowInfo.rowNum}`}
          ref={flatListRef}
          style={styles.listContent}
          data={currentList}
          extraData={selectionMode ? selectedIds : null}
          numColumns={rowInfo.rowNum}
          horizontal={false}
          maxToRenderPerBatch={6}
          // updateCellsBatchingPeriod={80}
          windowSize={10}
          initialNumToRender={12}
          renderItem={renderItem}
          keyExtractor={getkey}
          getItemLayout={getItemLayout}
          onScrollBeginDrag={handleScrollBeginDrag}
          onScroll={handleScroll}
          onLayout={handleListLayout}
          scrollEventThrottle={16}
          // onRefresh={onRefresh}
          // refreshing={refreshing}
          onEndReachedThreshold={0.5}
          onEndReached={handleLoadMore}
          progressViewOffset={progressViewOffset}
          ListHeaderComponent={listHeader}
          contentContainerStyle={[
            styles.listContentContainer,
            { paddingBottom: bottomSafePadding },
          ]}
          refreshControl={refreshControl}
          ListFooterComponent={footerComponent}
        />
      </View>
    )
  }
)

type FooterLabel = 'list_loading' | 'list_end' | 'list_error' | null
const Footer = ({ label, onLoadMore }: { label: FooterLabel; onLoadMore: () => void }) => {
  const theme = useTheme()
  const t = useI18n()
  const handlePress = () => {
    if (label != 'list_error') return
    onLoadMore()
  }
  return label ? (
    <View>
      <Text onPress={handlePress} style={styles.footer} color={theme['c-font-label']}>
        {t(label)}
      </Text>
    </View>
  ) : null
}
const styles = createStyle({
  container: {
    flex: 1,
  },
  list: {
    flex: 1,
  },
  listContent: {
    flexGrow: 1,
    flexShrink: 1,
  },
  listContentContainer: {},
  footer: {
    textAlign: 'center',
    padding: 10,
  },
})

export default List
