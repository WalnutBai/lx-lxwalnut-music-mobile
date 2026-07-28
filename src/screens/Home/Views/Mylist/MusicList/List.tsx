import { playList } from '@/core/player/player'
import { useMemo, useRef, useState, useEffect, forwardRef, useImperativeHandle } from 'react'
import {
  FlatList,
  View,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  type FlatListProps, Keyboard,
} from 'react-native'

import OnlineListItem from '@/components/OnlineList/ListItem';
import listState from '@/store/list/state'
import playerState from '@/store/player/state'
import { getListPosition, getListPrevSelectId, saveListPosition } from '@/utils/data'
// import { useMusicList } from '@/store/list/hook'
import { getListMusics, setActiveList } from '@/core/list'
import ListItem, { ITEM_HEIGHT } from './ListItem'
import { createStyle, getRowInfo } from '@/utils/tools'
import { usePlayInfo, usePlayMusicInfo } from '@/store/player/hook'
import type { Position } from './ListMenu'
import type { SelectMode } from './MultipleModeBar'
import { useActiveListId } from '@/store/list/hook'
import { useSettingValue } from '@/store/setting/hook'
import { beginListLoad, trackRenderItem, reportListLayout, settleCheck } from '@/utils/listRenderLog'
import { log } from '@/utils/log'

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
    const isShowAlbumName = useSettingValue('list.isShowAlbumName')
    const isShowInterval = useSettingValue('list.isShowInterval')
    const isShowSource = useSettingValue('list.isShowSource')
    const forceDoubleRefresh = useSettingValue('list.forceDoubleRefresh')
    const forceDoubleRefreshRef = useRef(forceDoubleRefresh)
    forceDoubleRefreshRef.current = forceDoubleRefresh
    const [refreshCount, setRefreshCount] = useState(0)
    const currentListLenRef = useRef(0)
    // —— 本地列表渲染诊断：容器量出真实宽高时记录，供计算逻辑排查 ——
    const handleContainerLayout = (e: any) => {
      const { width, height } = e.nativeEvent.layout
      if (width > 0 && height > 0) {
        reportListLayout(`mylist_${listState.activeListId}`, width, height)
      }
    }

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
            log.warn(`[VL Diag v5] updateList: id=${id} loaded ${list.length} items, firstItem=${list[0]?.id || 'none'} source=${list[0]?.source || '?'}`)
            setList([...list])
            currentListLenRef.current = list.length
            // 本地列表渲染诊断：记录本次应渲染数量并安排落盘检测
            if (list.length > 0) {
              beginListLoad(`mylist_${id}`, list.length, {
                windowSize: 8,
                maxToRenderPerBatch: 4,
                initialNumToRender: 12,
                getItemLayoutLength: ITEM_HEIGHT,
                source: 'local',
              })
              setTimeout(() => settleCheck(`mylist_${id}`, { stage: 'settle@800' }), 800)
              setTimeout(() => settleCheck(`mylist_${id}`, { stage: 'settle@2500' }), 2500)
            }
            if (forceDoubleRefreshRef.current && list.length > 0) {
              setTimeout(() => {
                console.warn('[forceDoubleRefresh] Mylist updateList 触发 extraData 刷新', list.length, '首')
                setList(list => [...list])
                setRefreshCount(c => c + 1)
              }, 50)
            }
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
          setList([...list])
          if (list.length > 0) {
            beginListLoad(`mylist_${id}`, list.length, {
              windowSize: 8,
              maxToRenderPerBatch: 4,
              initialNumToRender: 12,
              getItemLayoutLength: ITEM_HEIGHT,
              source: 'local',
            })
            setTimeout(() => settleCheck(`mylist_${id}`, { stage: 'settle@800' }), 800)
            setTimeout(() => settleCheck(`mylist_${id}`, { stage: 'settle@2500' }), 2500)
          }
          if (forceDoubleRefreshRef.current && list.length > 0 && currentListLenRef.current === 0) {
            currentListLenRef.current = list.length
            setTimeout(() => {
              console.warn('[forceDoubleRefresh] Mylist handleChange 触发 extraData 刷新', list.length, '首')
              setList(list => [...list])
              setRefreshCount(c => c + 1)
            }, 50)
          }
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

    const renderItemLogCountRef = useRef(0)
    const renderItem: FlatListType['renderItem'] = ({ item, index }) => {
      trackRenderItem(`mylist_${listState.activeListId}`, index)
      // 记录前 3 次和第 12 次的渲染调用（验证 initialNumToRender 是否生效）
      const logCount = renderItemLogCountRef.current
      if (logCount < 3 || index === 11) {
        log.warn(`[VL Diag v5] renderItem index=${index} id=${item.id} source=${item.source} totalLogs=${logCount + 1}`)
      }
      renderItemLogCountRef.current++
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
            isShowAlbumName={isShowAlbumName}
            isShowInterval={isShowInterval}
            listId='dailyrec_wy'
            showSource={isShowSource}
            showCover={showCover}
          />
        );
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
            isShowAlbumName={isShowAlbumName}
            isShowInterval={isShowInterval}
            showCover={showCover}
          />
        );
      }
    }
    const getkey: FlatListType['keyExtractor'] = (item) => item.id
    const getItemLayout: FlatListType['getItemLayout'] = (data, index) => {
      const len = ITEM_HEIGHT
      const off = ITEM_HEIGHT * index
      // 首次 + 每当返回异常值时记录
      if (index === 0 || len <= 0 || off < 0) {
        log.warn(`[VL Diag v5] getItemLayout index=${index} dataLen=${data?.length ?? '?'} → {length:${len}, offset:${off}}`)
      }
      return { length: len, offset: off, index }
    }

    const flatListDataLen = currentList.length
    log.warn(`[VL Diag v5] FlatList rendering: data.length=${flatListDataLen} numColumns=${rowInfo.current.rowNum} ITEM_HEIGHT=${ITEM_HEIGHT}`)
    return (
      <View style={styles.listWrap} onLayout={handleContainerLayout}>
        <FlatList
          ref={flatListRef}
          onScroll={handleScroll}
          style={styles.list}
          data={currentList}
          maxToRenderPerBatch={4}
          numColumns={rowInfo.current.rowNum}
          horizontal={false}
          // updateCellsBatchingPeriod={80}
          windowSize={8}
          removeClippedSubviews={true}
          initialNumToRender={12}
          renderItem={renderItem}
          keyExtractor={getkey}
          extraData={activeIndex + '_' + refreshCount}
          getItemLayout={getItemLayout}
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
})

export default List
