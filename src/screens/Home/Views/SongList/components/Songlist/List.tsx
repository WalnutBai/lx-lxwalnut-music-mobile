import { useRef, useState, useMemo, forwardRef, useImperativeHandle, useEffect, useCallback } from 'react'
import { FlatList, View, RefreshControl, type FlatListProps, Keyboard, type NativeScrollEvent, type NativeSyntheticEvent } from 'react-native'

import ListItem from './ListItem'
import { type ListInfoItem } from '@/store/songlist/state'
import { useLayout } from '@/utils/hooks'
import { useTheme } from '@/store/theme/hook'
import { useI18n } from '@/lang'
import { scaleSizeW } from '@/utils/pixelRatio'
import { createStyle } from '@/utils/tools'
import Text from '@/components/common/Text'
import { SONG_LIST_SCROLL_POSITION_KEY } from '@/config/constant'
import { getListPosition, saveListPosition } from '@/utils/data'

type FlatListType = FlatListProps<ListInfoItem>

const MIN_WIDTH = scaleSizeW(110)
const GAP = scaleSizeW(20)

export interface ListProps {
  onRefresh: () => void
  onLoadMore: () => void
  onOpenDetail: (item: ListInfoItem, index: number) => void
  /** 滚动位置记忆的存储 key；缺省用歌单界面的公共 key（搜索界面等其它使用方必须传独立 key） */
  scrollPositionKey?: string
}
export type Status = 'loading' | 'refreshing' | 'end' | 'error' | 'idle'

export interface ListType {
  setList: (list: ListInfoItem[], showSource?: boolean) => void
  setStatus: (val: Status) => void
  scrollToTop: () => void
}

export default forwardRef<ListType, ListProps>(
  ({ onRefresh, onLoadMore, onOpenDetail, scrollPositionKey = SONG_LIST_SCROLL_POSITION_KEY }, ref) => {
    const flatListRef = useRef<FlatList>(null)
  const [currentList, setList] = useState<ListInfoItem[]>([])
  const [showSource, setShowSource] = useState(false)
  const [status, setStatus] = useState<Status>('idle')
  const { onLayout, width } = useLayout()
  const theme = useTheme()
  // 恢复完成前禁止保存：FlatList 重挂载/数据刷新时初始 onScroll(0) 会覆盖已记忆位置
  const restoredRef = useRef(false)
  // 待恢复的目标偏移：FlatList 虚拟渲染下，数据刚就绪时内容高度可能不足以滚到目标位置，
  // scrollToOffset 会被钳制到顶部——需等内容高度增长（onContentSizeChange）后补试
  const pendingRestoreRef = useRef<number | null>(null)

  useImperativeHandle(
    ref,
    () => ({
      setList(list, showSource = false) {
        setList(list)
        setShowSource(showSource)
      },
      setStatus(val) {
        setStatus(val)
      },
      scrollToTop() {
        flatListRef.current?.scrollToOffset({ offset: 0, animated: false })
      },
    }),
    []
  )

  // 数据就绪（列表非空且已布局）后恢复上次滚动位置；恢复完成前 onScroll 不保存
  useEffect(() => {
    if (restoredRef.current || currentList.length === 0 || width == 0) return
    let cancelled = false
    void getListPosition(scrollPositionKey).then((offset) => {
      if (cancelled) return
      if (!offset) {
        // 无记忆位置：无需恢复，直接进入正常保存状态
        restoredRef.current = true
        return
      }
      pendingRestoreRef.current = offset
      applyPendingRestore()
    })
    return () => {
      cancelled = true
    }
  }, [currentList.length, width])

  // 尝试恢复滚动位置：若目标位置超过当前内容高度（FlatList 虚拟渲染尚未铺满），
  // scrollToOffset 会被钳制——保持 pending，等 onContentSizeChange 内容长高后再补试
  const applyPendingRestore = useCallback(() => {
    const target = pendingRestoreRef.current
    if (target == null) return
    flatListRef.current?.scrollToOffset({ offset: target, animated: false })
    pendingRestoreRef.current = null
    restoredRef.current = true
  }, [])

  const handleContentSizeChange = useCallback(
    (_w: number, h: number) => {
      const target = pendingRestoreRef.current
      if (target == null || h <= 0) return
      // 内容高度已能覆盖目标位置（内容高度比可视区多出的部分 ≥ 目标偏移）才执行恢复
      if (h - 100 >= target) {
        flatListRef.current?.scrollToOffset({ offset: target, animated: false })
        pendingRestoreRef.current = null
        restoredRef.current = true
      }
    },
    []
  )

  const handleScroll = useCallback(({ nativeEvent }: NativeSyntheticEvent<NativeScrollEvent>) => {
    if (!restoredRef.current) return
    void saveListPosition(scrollPositionKey, nativeEvent.contentOffset.y)
  }, [])

  const handleLoadMore = () => {
    if (status != 'idle') return
    onLoadMore()
  }

  const rowInfo = useMemo(() => {
    const w = width - GAP
    let n = width / (MIN_WIDTH + GAP)
    if (n > 10) n = 10
    const computedItemWidth = Math.floor(w / n)
    const num = Math.max(Math.floor(width / computedItemWidth), 2)
    return {
      num,
      width: (width - GAP) / num,
    }
  }, [width])

  const list = useMemo(() => {
    const result = [...currentList]
    let whiteItemNum = result.length % rowInfo.num
    if (whiteItemNum > 0) whiteItemNum = rowInfo.num - whiteItemNum
    for (let i = 0; i < whiteItemNum; i++) {
      result.push({
        id: `white__${i}`,
        play_count: '',
        author: '',
        name: '',
        img: '',
        desc: '',
        // @ts-expect-error placeholder item has no source
        source: '',
      })
    }
    return result
  }, [currentList, rowInfo])

  const renderItem: FlatListType['renderItem'] = ({ item, index }) => (
    <ListItem
      item={item}
      index={index}
      width={rowInfo.width}
      showSource={showSource}
      onPress={onOpenDetail}
    />
  )
  const getkey: FlatListType['keyExtractor'] = (item) => item.id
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
      <View style={{ width: '100%' }}>
        <Footer label={label} onLoadMore={onLoadMore} />
      </View>
    )
  }, [onLoadMore, status])

  return (
    <View style={styles.container} onLayout={onLayout}>
      {width == 0 ? null : (
        <FlatList
          key={`songlist_grid_${rowInfo.num}`}
          ref={flatListRef}
          style={styles.list}
          columnWrapperStyle={{ justifyContent: 'space-evenly' }}
          numColumns={rowInfo.num}
          data={list}
          maxToRenderPerBatch={4}
          onScroll={handleScroll}
          scrollEventThrottle={100}
          onScrollBeginDrag={Keyboard.dismiss}
          windowSize={8}
          removeClippedSubviews={true}
          renderItem={renderItem}
          keyExtractor={getkey}
          onEndReachedThreshold={0.6}
          onEndReached={handleLoadMore}
          onContentSizeChange={handleContentSizeChange}
          refreshControl={refreshControl}
          ListFooterComponent={footerComponent}
        />
      )}
    </View>
  )
})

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
    overflow: 'hidden',
  },
  list: {
    flex: 1,
    paddingLeft: 10,
    paddingRight: 10,
  },
  footer: {
    textAlign: 'center',
    padding: 10,
  },
})
