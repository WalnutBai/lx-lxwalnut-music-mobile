import { useMemo, useRef, useState, forwardRef, useImperativeHandle, useEffect } from 'react'
import {
  FlatList,
  type FlatListProps,
  Keyboard,
  RefreshControl,
  StyleSheet,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native'
import ListItem, { ITEM_HEIGHT } from './ListItem'
import { createStyle, getRowInfo, type RowInfoType } from '@/utils/tools'
import type { Position } from './ListMenu'
import type { SelectMode } from './MultipleModeBar'
import { useTheme } from '@/store/theme/hook'
import settingState from '@/store/setting/state'
import { useSettingValue } from '@/store/setting/hook'
import { useWindowSize } from '@/utils/hooks'
import { getPageScale } from '@/utils/pixelRatio'
import { useFontSize } from '@/store/common/hook'
import { LIST_ITEM_HEIGHT } from '@/config/constant'
import { MULTI_SELECT_BAR_HEIGHT } from './MultipleModeBar'
import { useI18n } from '@/lang'
import Text from '@/components/common/Text'
import { handlePlay } from './listAction'
import { useBottomPlayerSafePadding } from '@/hooks/useBottomPlayerSafePadding'

let onlineListInstanceCounter = 0

type FlatListType = FlatListProps<LX.Music.MusicInfoOnline>
export type { RowInfoType }

export interface ListProps {
  onShowMenu: (musicInfo: LX.Music.MusicInfoOnline, index: number, position: Position) => void
  onMuiltSelectMode: () => void
  onSelectAll: (isAll: boolean) => void
  onRefresh: () => void
  onLoadMore: () => void
  onPlayList?: (index: number) => void
  progressViewOffset?: number
  ListHeaderComponent?: FlatListType['ListEmptyComponent']
  ListFooterComponent?: FlatListType['ListFooterComponent']
  onScroll?: FlatListType['onScroll']
  checkHomePagerIdle: boolean
  rowType?: RowInfoType
  forcePlayList?: boolean
  playingId?: string | null
  listId?: string
  onListUpdate?: (list: LX.Music.MusicInfoOnline[]) => void
  variant?: 'default' | 'card'
  showIndex?: boolean
  cardStyle?: StyleProp<ViewStyle>
}

const CARD_ROW_GAP = 7

export interface ListType {
  setList: (list: LX.Music.MusicInfoOnline[], isAppend: boolean, showSource: boolean) => void
  setIsMultiSelectMode: (isMultiSelectMode: boolean) => void
  setSelectMode: (mode: SelectMode) => void
  selectAll: (isAll: boolean) => void
  getSelectedList: () => LX.Music.MusicInfoOnline[]
  getList: () => LX.Music.MusicInfoOnline[]
  setStatus: (val: Status) => void
  scrollToInfo: (info: LX.Music.MusicInfoOnline) => void
  scrollToTop: (animated?: boolean) => void
}

export type Status = 'loading' | 'refreshing' | 'end' | 'error' | 'idle'

const List = forwardRef<ListType, ListProps>(
  (
    {
      onShowMenu,
      onMuiltSelectMode,
      onSelectAll,
      onRefresh,
      listId,
      onLoadMore,
      onPlayList,
      progressViewOffset,
      ListHeaderComponent,
      ListFooterComponent,
      onScroll,
      checkHomePagerIdle,
      rowType,
      forcePlayList,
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
    const [currentList, setCurrentList] = useState<LX.Music.MusicInfoOnline[]>([])
    const [showSource, setShowSource] = useState(false)
    const isMultiSelectModeRef = useRef(false)
    const selectModeRef = useRef<SelectMode>('single')
    const prevSelectIndexRef = useRef(-1)
    const [selectedList, setSelectedList] = useState<LX.Music.MusicInfoOnline[]>([])
    const selectedListRef = useRef<LX.Music.MusicInfoOnline[]>([])
    const [visibleMultiSelect, setVisibleMultiSelect] = useState(false)
    const [status, setStatus] = useState<Status>('idle')
    const { width: winWidth, height: winHeight } = useWindowSize()
    const rowInfo = useMemo(() => getRowInfo(rowType), [rowType, winWidth, winHeight])
    const instanceIdRef = useRef(++onlineListInstanceCounter)

    useImperativeHandle(ref, () => ({
      setList(list, isAppend, showSource) {
        const tid = `online_${instanceIdRef.current}`

        setCurrentList(list)
        onListUpdate?.(list)
        setShowSource(showSource)
        if (!isAppend && selectedListRef.current.length)
          setSelectedList((selectedListRef.current = []))
      },
      setIsMultiSelectMode(isMultiSelectMode) {
        isMultiSelectModeRef.current = isMultiSelectMode
        if (!isMultiSelectMode) {
          prevSelectIndexRef.current = -1
          handleUpdateSelectedList([])
        }
        setVisibleMultiSelect(isMultiSelectMode)
      },
      setSelectMode(mode) {
        selectModeRef.current = mode
      },
      selectAll(isAll) {
        let list: LX.Music.MusicInfoOnline[]
        if (isAll) {
          list = [...currentList]
        } else {
          list = []
        }
        selectedListRef.current = list
        setSelectedList(list)
      },
      getSelectedList() {
        return selectedListRef.current
      },
      getList() {
        return currentList
      },
      setStatus(val) {
        setStatus(val)
      },
      scrollToInfo(info) {
        const index = currentList.findIndex((item) => item.id === info.id)
        if (index > -1) {
          flatListRef.current?.scrollToIndex({
            index: Math.floor(index / (rowInfo.rowNum ?? 1)),
            viewPosition: 0.3,
            animated: true,
          })
        }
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

    const handleUpdateSelectedList = (newList: LX.Music.MusicInfoOnline[]) => {
      if (selectedListRef.current.length && newList.length == currentList.length) onSelectAll(true)
      else if (selectedListRef.current.length == currentList.length) onSelectAll(false)
      selectedListRef.current = newList
      setSelectedList(newList)
    }

    const handleSelect = (item: LX.Music.MusicInfoOnline, pressIndex: number) => {
      let newList: LX.Music.MusicInfoOnline[]
      if (selectModeRef.current == 'single') {
        prevSelectIndexRef.current = pressIndex
        const index = selectedListRef.current.indexOf(item)
        if (index < 0) {
          newList = [...selectedListRef.current, item]
        } else {
          newList = [...selectedListRef.current]
          newList.splice(index, 1)
        }
      } else {
        if (selectedListRef.current.length) {
          const prevIndex = prevSelectIndexRef.current
          const currentIndex = pressIndex
          if (prevIndex == currentIndex) {
            newList = []
          } else if (currentIndex > prevIndex) {
            newList = currentList.slice(prevIndex, currentIndex + 1)
          } else {
            newList = currentList.slice(currentIndex, prevIndex + 1)
            newList.reverse()
          }
        } else {
          newList = [item]
          prevSelectIndexRef.current = pressIndex
        }
      }
      handleUpdateSelectedList(newList)
    }

    const handlePress = (item: LX.Music.MusicInfoOnline, index: number) => {
      requestAnimationFrame(() => {
        if (checkHomePagerIdle && !global.lx.homePagerIdle) return
        if (isMultiSelectModeRef.current) {
          handleSelect(item, index)
        } else {
          if ((forcePlayList || settingState.setting['list.isClickPlayList']) && onPlayList) {
            onPlayList(index)
          } else {
            handlePlay(currentList[index])
          }
        }
      })
    }

    const handleLongPress = (item: LX.Music.MusicInfoOnline, index: number) => {
      if (isMultiSelectModeRef.current) return
      prevSelectIndexRef.current = index
      handleUpdateSelectedList([item])
      onMuiltSelectMode()
    }

    const handleLoadMore = () => {
      if (status != 'idle') return
      onLoadMore()
    }

    const renderItem: FlatListType['renderItem'] = ({ item, index }) => {
      const row = (
        <ListItem
          item={item}
          index={index}
          listId={listId}
          showSource={showSource}
          onPress={handlePress}
          onLongPress={handleLongPress}
          onShowMenu={onShowMenu}
          selectedList={selectedList}
          playingId={playingId}
          rowInfo={rowInfo}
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
            paddingHorizontal: 6.6,
            paddingVertical: CARD_ROW_GAP / 2,
          }}
        >
          <View
            style={[
              styles.cardInner,
              {
                // 卡片面：与底栏同款暗色卡（原来吃页面底 12% 黑）
                backgroundColor: theme['c-music-bar'] || theme['c-page-base'],
                borderColor: theme['c-surface-border'],
              },
              cardStyle,
            ]}
          >
            {row}
          </View>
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
          style={{ width: '100%', paddingBottom: visibleMultiSelect ? MULTI_SELECT_BAR_HEIGHT : 0 }}
        >
          <Footer label={label} onLoadMore={onLoadMore} />
        </View>
      )
    }, [onLoadMore, status, visibleMultiSelect, ListFooterComponent])

    const handleScrollBeginDrag = () => {
      if (listId !== 'search') Keyboard.dismiss()
    }

    return (
      <View style={styles.list}>
        <FlatList
          key={`onlinelist_grid_${rowInfo.rowNum}`}
          ref={flatListRef}
          style={styles.listContent}
          data={currentList}
          extraData={currentList.length}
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
          onScroll={onScroll}
          scrollEventThrottle={16}
          // onRefresh={onRefresh}
          // refreshing={refreshing}
          onEndReachedThreshold={0.5}
          onEndReached={handleLoadMore}
          progressViewOffset={progressViewOffset}
          ListHeaderComponent={ListHeaderComponent}
          contentContainerStyle={[styles.listContentContainer, { paddingBottom: bottomSafePadding }]}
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
  cardInner: {
    flex: 1,
    borderRadius: 7,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
  },
  footer: {
    textAlign: 'center',
    padding: 10,
  },
})

export default List
