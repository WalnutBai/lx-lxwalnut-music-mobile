//
import {
  useRef,
  useState,
  useMemo,
  forwardRef,
  useImperativeHandle,
  useEffect,
  useCallback,
} from 'react'
import {
  FlatList,
  View,
  RefreshControl,
  type FlatListProps,
  Keyboard,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from 'react-native'

import ListItem from './ListItem'
import { type ListInfoItem } from '@/store/songlist/state'
import { useLayout, useWindowSize } from '@/utils/hooks'
import { useTheme } from '@/store/theme/hook'
import { useI18n } from '@/lang'
import { scaleSizeW, getPageScale } from '@/utils/pixelRatio'
import { createStyle } from '@/utils/tools'
import Text from '@/components/common/Text'
import { SONG_LIST_SCROLL_POSITION_KEY } from '@/config/constant'
import { useBottomPlayerSafePadding } from '@/hooks/useBottomPlayerSafePadding'
import { getListPosition, saveListPosition } from '@/utils/data'

type FlatListType = FlatListProps<ListInfoItem>

const MIN_WIDTH = scaleSizeW(110)
const GAP = scaleSizeW(20)
const RESTORE_TOLERANCE = 80
const RESTORE_MAX_ATTEMPTS = 30
const RESTORE_TIMEOUT = 3000
const END_REACHED_RATIO = 0.6
const END_SCROLL_TRIGGER_RATIO = 3
const LOAD_MORE_COOLDOWN = 500
const ERROR_RETRY_COOLDOWN = 3000
const ERROR_RETRY_MAX = 3
const AUTO_REFIRE_MAX = 2

export interface ListProps {
  onRefresh: () => void
  onLoadMore: () => void
  onOpenDetail: (item: ListInfoItem, index: number) => void
  scrollPositionKey?: string
  onScroll?: FlatListType['onScroll']
}
export type Status = 'loading' | 'refreshing' | 'end' | 'error' | 'idle'

export interface ListType {
  setList: (list: ListInfoItem[], showSource?: boolean) => void
  setStatus: (val: Status) => void
  scrollToTop: () => void
}

export default forwardRef<ListType, ListProps>(
  (
    {
      onRefresh,
      onLoadMore,
      onOpenDetail,
      scrollPositionKey = SONG_LIST_SCROLL_POSITION_KEY,
      onScroll,
    },
    ref
  ) => {
    const bottomSafePadding = useBottomPlayerSafePadding()
    const flatListRef = useRef<FlatList>(null)
    const [currentList, setList] = useState<ListInfoItem[]>([])
    const [showSource, setShowSource] = useState(false)
    const [status, setStatus] = useState<Status>('idle')
    const { onLayout, width } = useLayout()
    const { width: windowW } = useWindowSize()
    const pageScale = getPageScale(windowW)
    const rowInfo = useMemo(() => {
      const w = Math.max(width - GAP, 1)
      let n = width / (MIN_WIDTH + GAP)
      if (!(n > 0)) n = 1
      if (n > 10) n = 10
      const computedItemWidth = Math.max(Math.floor(w / n), 1)
      const num = Math.max(Math.floor(width / computedItemWidth), 2)
      return {
        num,
        width: Math.max(Math.floor(w / num), 1),
      }
    }, [width])
    const theme = useTheme()

    const statusRef = useRef<Status>('idle')
    useEffect(() => {
      statusRef.current = status
    }, [status])

    const pendingRestoreRef = useRef<number | null>(null)
    const restoreAttemptsRef = useRef(0)
    const restoreTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
    const lastRestoreHeightRef = useRef(0)
    const memoryReadRef = useRef(false)
    const maxOffsetRef = useRef(0)
    const lastOffsetRef = useRef(0)
    const metricsRef = useRef({ offset: 0, contentH: 0, viewportH: 0 })

    useEffect(() => {
      maxOffsetRef.current = 0
      lastOffsetRef.current = 0
      metricsRef.current.offset = 0
      metricsRef.current.contentH = 0
    }, [rowInfo.num])

    const finishRestore = useCallback(() => {
      pendingRestoreRef.current = null
      restoreAttemptsRef.current = 0
      lastRestoreHeightRef.current = 0
      if (restoreTimerRef.current != null) {
        clearTimeout(restoreTimerRef.current)
        restoreTimerRef.current = null
      }
    }, [])

    const runRestoreStep = useCallback(
      (contentHeight?: number, actualOffset?: number) => {
        const target = pendingRestoreRef.current
        if (target == null) return

        if (actualOffset != null && Math.abs(actualOffset - target) <= RESTORE_TOLERANCE) {
          finishRestore()
          void saveListPosition(scrollPositionKey, target)
          return
        }

        if (contentHeight != null) {
          if (contentHeight < target) return
          if (contentHeight <= lastRestoreHeightRef.current) return
          lastRestoreHeightRef.current = contentHeight
        }

        if (++restoreAttemptsRef.current > RESTORE_MAX_ATTEMPTS) {
          finishRestore()
          return
        }
        flatListRef.current?.scrollToOffset({ offset: target, animated: false })
      },
      [finishRestore, scrollPositionKey]
    )

    useEffect(() => {
      if (memoryReadRef.current || currentList.length === 0 || width == 0) return
      memoryReadRef.current = true
      let cancelled = false
      const key = scrollPositionKey
      void getListPosition(key).then((offset) => {
        if (cancelled) return
        if (!offset) return
        pendingRestoreRef.current = offset
        restoreAttemptsRef.current = 0
        lastRestoreHeightRef.current = 0
        runRestoreStep()
        restoreTimerRef.current = setTimeout(() => {
          if (pendingRestoreRef.current == null) return
          finishRestore()
        }, RESTORE_TIMEOUT)
      })
      return () => {
        cancelled = true
      }
    }, [currentList.length, width, scrollPositionKey, runRestoreStep, finishRestore])

    useEffect(
      () => () => {
        if (restoreTimerRef.current != null) clearTimeout(restoreTimerRef.current)
      },
      []
    )

    useImperativeHandle(
      ref,
      () => ({
        setList(list, showSource = false) {
          setList(list)
          setShowSource(showSource)
        },
        setStatus(val) {
          statusRef.current = val
          setStatus(val)
        },
        scrollToTop() {
          finishRestore()
          memoryReadRef.current = true
          maxOffsetRef.current = 0
          lastOffsetRef.current = 0
          metricsRef.current.offset = 0
          void saveListPosition(scrollPositionKey, 0)
          flatListRef.current?.scrollToOffset({ offset: 0, animated: false })
        },
      }),
      [finishRestore, scrollPositionKey]
    )

    const lastLoadMoreAtRef = useRef(0)
    const errorRetryCountRef = useRef(0)
    useEffect(() => {
      errorRetryCountRef.current = 0
    }, [currentList.length])

    const handleLoadMore = useCallback(() => {
      const current = statusRef.current
      if (current == 'end' || current == 'loading' || current == 'refreshing') return
      const isError = current == 'error'
      if (isError && errorRetryCountRef.current >= ERROR_RETRY_MAX) return
      const now = Date.now()
      if (now - lastLoadMoreAtRef.current < (isError ? ERROR_RETRY_COOLDOWN : LOAD_MORE_COOLDOWN)) {
        return
      }
      lastLoadMoreAtRef.current = now
      if (isError) errorRetryCountRef.current += 1
      onLoadMore()
    }, [onLoadMore])

    const handleEndReached = useCallback(() => {
      handleLoadMore()
    }, [handleLoadMore])

    const handleScroll = useCallback(
      ({ nativeEvent }: NativeSyntheticEvent<NativeScrollEvent>) => {
        const { contentOffset, contentSize, layoutMeasurement } = nativeEvent

        lastOffsetRef.current = contentOffset.y
        if (contentOffset.y > maxOffsetRef.current) maxOffsetRef.current = contentOffset.y

        metricsRef.current.offset = contentOffset.y
        metricsRef.current.contentH = contentSize.height
        metricsRef.current.viewportH = layoutMeasurement.height

        if (pendingRestoreRef.current != null) {
          runRestoreStep(contentSize.height, contentOffset.y)
        } else {
          void saveListPosition(scrollPositionKey, contentOffset.y)
        }

        if (contentSize.height === 0 || layoutMeasurement.height === 0) return
        const distanceToEnd = contentSize.height - contentOffset.y - layoutMeasurement.height
        if (distanceToEnd <= layoutMeasurement.height * END_SCROLL_TRIGGER_RATIO) {
          handleLoadMore()
        }
      },
      [handleLoadMore, runRestoreStep, scrollPositionKey]
    )

    const handleScrollSettled = useCallback(() => {
      const { contentH, viewportH } = metricsRef.current
      const gapToDeepest = maxOffsetRef.current - lastOffsetRef.current
      const nearDeepest = maxOffsetRef.current > 0 && gapToDeepest <= Math.max(2, viewportH)
      const nearEnd =
        contentH > 0 &&
        viewportH > 0 &&
        contentH - lastOffsetRef.current - viewportH <= viewportH * END_SCROLL_TRIGGER_RATIO
      if (!nearDeepest && !nearEnd) return
      handleLoadMore()
    }, [handleLoadMore])

    const handleScrollBeginDrag = useCallback(() => {
      Keyboard.dismiss()
      finishRestore()
    }, [finishRestore])

    const handleContentSizeChange = useCallback(
      (_contentWidth: number, contentHeight: number) => {
        metricsRef.current.contentH = contentHeight

        if (pendingRestoreRef.current == null) return
        if (contentHeight <= lastRestoreHeightRef.current) return
        runRestoreStep(contentHeight)
      },
      [runRestoreStep]
    )

    const autoRefireCountRef = useRef(0)
    useEffect(() => {
      autoRefireCountRef.current = 0
    }, [currentList.length])
    useEffect(() => {
      if (currentList.length === 0) return
      const m = metricsRef.current
      if (m.viewportH === 0 || m.contentH === 0) return
      const stillInZone =
        m.contentH - m.offset - m.viewportH <= m.viewportH * END_SCROLL_TRIGGER_RATIO
      if (!stillInZone) return
      if (autoRefireCountRef.current >= AUTO_REFIRE_MAX) return
      autoRefireCountRef.current += 1
      handleLoadMore()
    }, [currentList.length, status, handleLoadMore])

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

    const renderItem: FlatListType['renderItem'] = ({ item, index }) => {
      return (
        <ListItem
          item={item}
          index={index}
          width={rowInfo.width}
          pageScale={pageScale}
          showSource={showSource}
          onPress={onOpenDetail}
        />
      )
    }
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
          <Footer label={label} onLoadMore={handleLoadMore} />
        </View>
      )
    }, [handleLoadMore, status])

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
            windowSize={8}
            maxToRenderPerBatch={14}
            updateCellsBatchingPeriod={30}
            onScroll={
              onScroll
                ? (e) => {
                    handleScroll(e)
                    onScroll(e)
                  }
                : handleScroll
            }
            scrollEventThrottle={100}
            onScrollBeginDrag={handleScrollBeginDrag}
            onScrollEndDrag={handleScrollSettled}
            onMomentumScrollEnd={handleScrollSettled}
            onContentSizeChange={handleContentSizeChange}
            onEndReached={handleEndReached}
            removeClippedSubviews={false}
            renderItem={renderItem}
            keyExtractor={getkey}
            onEndReachedThreshold={END_REACHED_RATIO}
            refreshControl={refreshControl}
            ListFooterComponent={footerComponent}
            contentContainerStyle={[
              styles.listContentContainer,
              { paddingBottom: bottomSafePadding },
            ]}
          />
        )}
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
    overflow: 'hidden',
  },
  list: {
    flex: 1,
    paddingLeft: 10,
    paddingRight: 10,
  },
  listContentContainer: {},
  footer: {
    textAlign: 'center',
    padding: 10,
  },
})
