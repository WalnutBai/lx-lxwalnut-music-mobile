import { playList } from '@/core/player/player'
import { useMemo, useRef, useState, useEffect, forwardRef, useImperativeHandle } from 'react'
import {
  FlatList,
  View,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  type FlatListProps,
  Keyboard,
} from 'react-native'

import OnlineListItem from '@/components/OnlineList/ListItem'
import listState from '@/store/list/state'
import playerState from '@/store/player/state'
import { getListPosition, getListPrevSelectId, saveListPosition } from '@/utils/data'
// import { useMusicList } from '@/store/list/hook'
import { getListMusics, setActiveList } from '@/core/list'
import ListItem, { ITEM_HEIGHT } from './ListItem'
import { createStyle, getRowInfo } from '@/utils/tools'
import { getPageScale } from '@/utils/pixelRatio'
import { useWindowSize } from '@/utils/hooks'
import { useFontSize } from '@/store/common/hook'
import { LIST_ITEM_HEIGHT } from '@/config/constant'
import { usePlayInfo, usePlayMusicInfo } from '@/store/player/hook'
import type { Position } from './ListMenu'
import type { SelectMode } from './MultipleModeBar'
import { useActiveListId } from '@/store/list/hook'
import { useSettingValue } from '@/store/setting/hook'
import { useBottomPlayerSafePadding } from '@/hooks/useBottomPlayerSafePadding'

type FlatListType = FlatListProps<LX.Music.MusicInfo>

export interface ListProps {
  onShowMenu: (musicInfo: LX.Music.MusicInfo, index: number, position: Position) => void
  onMuiltSelectMode: () => void
  onSelectAll: (isAll: boolean) => void
  showCover: boolean
}
export interface ListType {
  setIsMultiSelectMode: (isMultiSelectMode: boolean) => void
  setSelectMode: (mode: SelectMode) => void
  selectAll: (isAll: boolean) => void
  getSelectedList: () => LX.List.ListMusics
  scrollToInfo: (info: LX.Music.MusicInfo) => void
  scrollToTop: () => void
}

const usePlayIndex = () => {
  const activeListId = useActiveListId()
  const playMusicInfo = usePlayMusicInfo()
  const playInfo = usePlayInfo()

  const playIndex = useMemo(() => {
    return playMusicInfo.listId == activeListId ? playInfo.playIndex : -1
  }, [activeListId, playInfo.playIndex, playMusicInfo.listId])

  return playIndex
}

const List = forwardRef<ListType, ListProps>(
  ({ onShowMenu, onMuiltSelectMode, onSelectAll, showCover }, ref) => {
    const bottomSafePadding = useBottomPlayerSafePadding()
    // 行高与 ListItem 内部高度同公式（设计高×k×应用字体倍率），保证 getItemLayout 与实际渲染一致
    const { width: windowW } = useWindowSize()
    const appFontSize = useFontSize()
    const pageScale = getPageScale(windowW)
    const rowHeight =
      pageScale > 1 ? Math.round(LIST_ITEM_HEIGHT * pageScale * appFontSize) : ITEM_HEIGHT
    // const t = useI18n()
    const flatListRef = useRef<FlatList>(null)
    const [currentList, setList] = useState<LX.List.ListMusics>([])
    const listFirstScrollRef = useRef(false)
    const isMultiSelectModeRef = useRef(false)
    const selectModeRef = useRef<SelectMode>('single')
    const prevSelectIndexRef = useRef(-1)
    const [selectedList, setSelectedList] = useState<LX.List.ListMusics>([])
    const selectedListRef = useRef<LX.List.ListMusics>([])
    const currentListIdRef = useRef('')
    const waitJumpListPositionRef = useRef(false)
    const rowInfo = useRef(getRowInfo())
    const isShowSource = useSettingValue('list.isShowSource')

    useImperativeHandle(ref, () => ({
      setIsMultiSelectMode(isMultiSelectMode) {
        isMultiSelectModeRef.current = isMultiSelectMode
        if (!isMultiSelectMode) {
          prevSelectIndexRef.current = -1
          handleUpdateSelectedList([])
        }
      },
      setSelectMode(mode) {
        selectModeRef.current = mode
      },
      selectAll(isAll) {
        let list: LX.List.ListMusics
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
      scrollToInfo(info) {
        void getListMusics(listState.activeListId).then((list) => {
          const index = list.findIndex((m) => m.id == info.id)
          if (index < 0) return
          flatListRef.current?.scrollToIndex({
            index: Math.floor(index / (rowInfo.current.rowNum ?? 1)),
            viewPosition: 0.3,
            animated: true,
          })
        })
      },
      scrollToTop() {
        flatListRef.current?.scrollToOffset({
          offset: 0,
          animated: true,
        })
      },
    }))

    useEffect(() => {
      let isUpdateingList = true
      const updateList = (id: string) => {
        if (currentListIdRef.current == id) return
        isUpdateingList = true
        currentListIdRef.current = id
        void Promise.all([getListMusics(id), getListPosition(id)]).then(([list, position]) => {
          requestAnimationFrame(() => {
            if (currentListIdRef.current != id) return
            selectedListRef.current = []
            setSelectedList([])
            // 同一首歌可能被多次添加到本地列表（手动添加/同步导入），按 id 去重避免 FlatList key 冲突
            const seen = new Set<string>()
            const deduped = list.filter((item) => {
              if (seen.has(item.id)) return false
              seen.add(item.id)
              return true
            })
            setList([...deduped])
            requestAnimationFrame(() => {
              isUpdateingList = false
              listFirstScrollRef.current = true
              if (waitJumpListPositionRef.current) {
                waitJumpListPositionRef.current = false
                if (playerState.playMusicInfo.listId == id && playerState.playInfo.playIndex > -1) {
                  try {
                    flatListRef.current?.scrollToIndex({
                      index: Math.floor(
                        playerState.playInfo.playIndex / (rowInfo.current.rowNum ?? 1)
                      ),
                      viewPosition: 0.3,
                      animated: false,
                    })
                    return
                  } catch {}
                }
              }
              flatListRef.current?.scrollToOffset({ offset: position, animated: false })
            })
          })
        })
      }
      const handleChange = (ids: string[]) => {
        if (!ids.includes(listState.activeListId)) return
        const id = listState.activeListId
        if (isUpdateingList) return
        void getListMusics(id).then((list) => {
          if (currentListIdRef.current != id) return
          selectedListRef.current = []
          setSelectedList([])
          const seen = new Set<string>()
          const deduped = list.filter((item) => {
            if (seen.has(item.id)) return false
            seen.add(item.id)
            return true
          })
          setList([...deduped])
        })
      }

      const handleJumpPosition = () => {
        requestAnimationFrame(() => {
          const listId = playerState.playMusicInfo.listId
          if (!listId) return
          if (listId != listState.activeListId) {
            setActiveList(listId)
            if (currentListIdRef.current != listId) waitJumpListPositionRef.current = true
          } else if (playerState.playInfo.playIndex > -1) {
            if (isUpdateingList) waitJumpListPositionRef.current = true
            else {
              try {
                flatListRef.current?.scrollToIndex({
                  index: Math.floor(playerState.playInfo.playIndex / (rowInfo.current.rowNum ?? 1)),
                  viewPosition: 0.3,
                  animated: true,
                })
              } catch {}
            }
          }
        })
      }
      if (global.lx.jumpMyListPosition) {
        global.lx.jumpMyListPosition = false
        if (playerState.playMusicInfo.listId) {
          waitJumpListPositionRef.current = true
          updateList(playerState.playMusicInfo.listId)
        } else void getListPrevSelectId().then(updateList)
      } else void getListPrevSelectId().then(updateList)

      global.state_event.on('mylistToggled', updateList)
      global.app_event.on('myListMusicUpdate', handleChange)
      global.app_event.on('jumpListPosition', handleJumpPosition)

      return () => {
        global.state_event.off('mylistToggled', updateList)
        global.app_event.off('myListMusicUpdate', handleChange)
        global.app_event.off('jumpListPosition', handleJumpPosition)
      }
    }, [])

    const activeIndex = usePlayIndex()
    const handlePlay = (index: number) => {
      void playList(listState.activeListId, index)
    }

    const handleUpdateSelectedList = (newList: LX.List.ListMusics) => {
      if (selectedListRef.current.length && newList.length == currentList.length) onSelectAll(true)
      else if (selectedListRef.current.length == currentList.length) onSelectAll(false)
      selectedListRef.current = newList
      setSelectedList(newList)
    }
    const handleSelect = (item: LX.Music.MusicInfo, pressIndex: number) => {
      let newList: LX.List.ListMusics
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

    const handlePress = (item: LX.Music.MusicInfo, index: number) => {
      // console.log(global.lx.homePagerIdle)
      requestAnimationFrame(() => {
        // console.log(global.lx.homePagerIdle)
        if (!global.lx.homePagerIdle) return
        if (isMultiSelectModeRef.current) {
          handleSelect(item, index)
        } else {
          handlePlay(index)
        }
      })
    }

    const handleLongPress = (item: LX.Music.MusicInfo, index: number) => {
      if (isMultiSelectModeRef.current) return
      prevSelectIndexRef.current = index
      handleUpdateSelectedList([item])
      onMuiltSelectMode()
    }

    const handleScroll = ({ nativeEvent }: NativeSyntheticEvent<NativeScrollEvent>) => {
      if (listFirstScrollRef.current) {
        listFirstScrollRef.current = false
        return
      }
      void saveListPosition(listState.activeListId, nativeEvent.contentOffset.y)
    }

    const renderItem: FlatListType['renderItem'] = ({ item, index }) => {
      if (item.source === 'wy') {
        return (
          <OnlineListItem
            item={item as LX.Music.MusicInfoOnline}
            index={index}
            onPress={handlePress}
            onLongPress={handleLongPress}
            onShowMenu={onShowMenu}
            selectedList={selectedList as LX.Music.MusicInfoOnline[]}
            playingId={playerState.playMusicInfo.musicInfo?.id ?? ''}
            rowInfo={rowInfo.current}
            listId="dailyrec_wy"
            showSource={isShowSource}
            showCover={showCover}
          />
        )
      } else {
        return (
          <ListItem
            item={item}
            index={index}
            activeIndex={activeIndex}
            onScrollBeginDrag={Keyboard.dismiss}
            onPress={handlePress}
            onLongPress={handleLongPress}
            onShowMenu={onShowMenu}
            selectedList={selectedList}
            rowInfo={rowInfo.current}
            showCover={showCover}
          />
        )
      }
    }
    const getkey: FlatListType['keyExtractor'] = (item, index) => {
      // 同一首歌在列表里存了两份（手动重复添加/同步导入）时 id 撞车，
      // 用 index 兜底保证 key 唯一，避免 React "two children with the same key" 警告
      const dupCount = currentList.filter((i) => i.id === item.id).length
      return dupCount > 1 ? `${item.id}_${index}` : item.id
    }
    const getItemLayout: FlatListType['getItemLayout'] = (data, index) => {
      const len = rowHeight
      const off = rowHeight * index
      return { length: len, offset: off, index }
    }

    return (
      <View style={styles.listWrap}>
        <FlatList
          key={`musiclist_grid_${rowInfo.current.rowNum}`}
          ref={flatListRef}
          onScroll={handleScroll}
          style={styles.list}
          data={currentList}
          maxToRenderPerBatch={4}
          numColumns={rowInfo.current.rowNum}
          horizontal={false}
          // updateCellsBatchingPeriod={80}
          windowSize={8}
          // ⚠️ 关闭裁剪：Android 上 removeClippedSubviews 按「估算」的单元格位置裁原生视图。
          // 本列表是多列 + 可变行高（标题 1~2 行），挂载时序异常时（如播放中从播放详情页返回）
          // 会把仍在视口内的行整行 GONE 掉；全部 cell 被 GONE 后内容容器高度塌成 0，
          // 原生 scroll 事件随之带上 contentSize.height=0，被 _onScroll 写回
          // _scrollMetrics.contentLength → 命中 VirtualizedList 的 `contentLength <= 0` 短路保护
          // （_adjustCellsAroundViewport 提前 return），渲染窗口永久卡在 initialNumToRender=12，
          // 表现为「播放后打开歌单只渲染顶部 12 首、退出重进才恢复」。2026-09-15 定位。
          // 与 4443585 关闭多列网格裁剪（歌单网格 / 本地专辑 / 本地歌手）的修复同源。
          removeClippedSubviews={false}
          initialNumToRender={12}
          renderItem={renderItem}
          keyExtractor={getkey}
          extraData={activeIndex}
          getItemLayout={getItemLayout}
          contentContainerStyle={[styles.listContentContainer, { paddingBottom: bottomSafePadding }]}
        />
      </View>
    )
  }
)

const styles = createStyle({
  container: {
    flex: 1,
  },
  listWrap: {
    flex: 1,
  },
  list: {
    flexGrow: 1,
    flexShrink: 1,
  },
  // 底部留出悬浮迷你播放器的高度，避免最后一首歌被胶囊盖住点不到
  listContentContainer: {},
})

export default List
