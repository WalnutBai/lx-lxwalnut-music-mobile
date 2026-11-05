import { playList } from '@/core/player/player'
import {
  useMemo,
  useRef,
  useState,
  useEffect,
  useCallback,
  forwardRef,
  useImperativeHandle,
} from 'react'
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
import { getListMusics, setActiveList } from '@/core/list'
import ListItem, { ITEM_HEIGHT } from './ListItem'
import { createStyle, getRowInfo } from '@/utils/tools'
import { getPageScale } from '@/utils/pixelRatio'
import { useWindowSize } from '@/utils/hooks'
import { useFontSize } from '@/store/common/hook'
import { LIST_ITEM_HEIGHT } from '@/config/constant'
import { usePlayInfo, usePlayMusicInfo } from '@/store/player/hook'
import type { Position } from './ListMenu'
import { useActiveListId } from '@/store/list/hook'
import { useSettingValue } from '@/store/setting/hook'
import { useBottomPlayerSafePadding } from '@/hooks/useBottomPlayerSafePadding'
import {
  getActiveNavId,
  isOnlinePlaylistNav,
  isUserListKey,
  registerListLocator,
} from '@/core/listLocator'

type FlatListType = FlatListProps<LX.Music.MusicInfo>

export interface ListProps {
  onShowMenu: (musicInfo: LX.Music.MusicInfo, index: number, position: Position) => void
  showCover: boolean
}
export interface ListType {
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
  ({ onShowMenu, showCover }, ref) => {
    const bottomSafePadding = useBottomPlayerSafePadding()
    const { width: windowW } = useWindowSize()
    const appFontSize = useFontSize()
    const pageScale = getPageScale(windowW)
    const rowHeight =
      pageScale > 1 ? Math.round(LIST_ITEM_HEIGHT * pageScale * appFontSize) : ITEM_HEIGHT
    const flatListRef = useRef<FlatList>(null)
    const [currentList, setList] = useState<LX.List.ListMusics>([])
    const listFirstScrollRef = useRef(false)
    const currentListIdRef = useRef('')
    const waitJumpListPositionRef = useRef(false)
    const rowInfo = useRef(getRowInfo())
    const isShowSource = useSettingValue('list.isShowSource')

    useImperativeHandle(ref, () => ({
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

    const isUpdatingListRef = useRef(true)

    useEffect(() => {
      const updateList = (id: string) => {
        if (currentListIdRef.current == id) return
        isUpdatingListRef.current = true
        currentListIdRef.current = id
        void Promise.all([getListMusics(id), getListPosition(id)]).then(([list, position]) => {
          requestAnimationFrame(() => {
            if (currentListIdRef.current != id) return
            const seen = new Set<string>()
            const deduped = list.filter((item) => {
              if (seen.has(item.id)) return false
              seen.add(item.id)
              return true
            })
            setList([...deduped])
            requestAnimationFrame(() => {
              isUpdatingListRef.current = false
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
        if (isUpdatingListRef.current) return
        void getListMusics(id).then((list) => {
          if (currentListIdRef.current != id) return
          const seen = new Set<string>()
          const deduped = list.filter((item) => {
            if (seen.has(item.id)) return false
            seen.add(item.id)
            return true
          })
          setList([...deduped])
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

      return () => {
        global.state_event.off('mylistToggled', updateList)
        global.app_event.off('myListMusicUpdate', handleChange)
      }
    }, [])

    const scrollToPlaying = useCallback((): boolean | void => {
      const listId = playerState.playMusicInfo.listId
      const sameList = !!listId && listId == listState.activeListId
      const playIndex = playerState.playInfo.playIndex
      requestAnimationFrame(() => {
        if (!listId) return
        if (listId != listState.activeListId) {
          setActiveList(listId)
          if (currentListIdRef.current != listId) waitJumpListPositionRef.current = true
        } else if (playerState.playInfo.playIndex > -1) {
          if (isUpdatingListRef.current) waitJumpListPositionRef.current = true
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
      if (!sameList) return
      if (playIndex < 0) return false
      return isUpdatingListRef.current ? undefined : true
    }, [])

    useEffect(() => {
      return registerListLocator(isUserListKey, {
        priority: 10,
        navId: () => {
          const current = getActiveNavId()
          return isOnlinePlaylistNav(current) ? current : 'nav_my_playlist'
        },
        isActive: () => isOnlinePlaylistNav(getActiveNavId()),
        scroll: scrollToPlaying,
      })
    }, [scrollToPlaying])

    const activeIndex = usePlayIndex()
    const handlePlay = (index: number) => {
      void playList(listState.activeListId, index)
    }

    const handlePress = (item: LX.Music.MusicInfo, index: number) => {
      requestAnimationFrame(() => {
        if (!global.lx.homePagerIdle) return
        handlePlay(index)
      })
    }

    const handleLongPress = () => {}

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
            rowInfo={rowInfo.current}
            showCover={showCover}
          />
        )
      }
    }
    const getkey: FlatListType['keyExtractor'] = (item, index) => {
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
          removeClippedSubviews={false}
          initialNumToRender={12}
          renderItem={renderItem}
          keyExtractor={getkey}
          extraData={activeIndex}
          getItemLayout={getItemLayout}
          contentContainerStyle={[
            styles.listContentContainer,
            { paddingBottom: bottomSafePadding },
          ]}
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
  listContentContainer: {},
})

export default List
