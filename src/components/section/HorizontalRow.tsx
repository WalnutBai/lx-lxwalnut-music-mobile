import { memo, useCallback, useEffect, useMemo, useRef, type MutableRefObject } from 'react'
import { FlatList, View, type ListRenderItem, type StyleProp, type ViewStyle } from 'react-native'

import { scaleSizeH, scaleSizeW } from '@/utils/pixelRatio'
import { PAGE } from '@/theme/sectionMetrics'

export interface HorizontalRowType {
  scrollToIndex: (index: number, animated?: boolean) => void
}

interface HorizontalRowProps<T> {
  data: readonly T[]
  renderItem: ListRenderItem<T>
  itemWidth: number
  itemHeight?: number
  gap?: number
  contentPaddingHorizontal?: number
  keyExtractor: (item: T, index: number) => string
  ListEmptyComponent?: React.ComponentType<unknown> | React.ReactElement | null
  removeClippedSubviews?: boolean
  style?: StyleProp<ViewStyle>
  testID?: string
  /** Lets the owner scroll this row to a specific item (used by long-press locating). */
  rowRef?: MutableRefObject<HorizontalRowType | null>
}

const Separator = memo(({ width }: { width: number }) => <View style={{ width }} />)

const SHORT_ROW_MAX = 8

function HorizontalRowInner<T>({
  data,
  renderItem,
  itemWidth,
  itemHeight,
  gap = PAGE.rowGap,
  contentPaddingHorizontal = PAGE.paddingH,
  keyExtractor,
  ListEmptyComponent,
  removeClippedSubviews = false,
  style,
  testID,
  rowRef,
}: HorizontalRowProps<T>) {
  const itemWidthPx = scaleSizeW(itemWidth)
  const gapPx = scaleSizeW(gap)
  const paddingPx = scaleSizeW(contentPaddingHorizontal)
  const heightPx = itemHeight == null ? undefined : scaleSizeH(itemHeight)
  const listRef = useRef<FlatList<T>>(null)

  useEffect(() => {
    if (!rowRef) return
    rowRef.current = {
      scrollToIndex(index, animated = true) {
        if (index < 0) return
        try {
          listRef.current?.scrollToIndex({ index, viewPosition: 0.5, animated })
        } catch {}
      },
    }
    return () => {
      rowRef.current = null
    }
  }, [rowRef])

  const getItemLayout = useCallback(
    (_data: ArrayLike<T> | null | undefined, index: number) => ({
      length: itemWidthPx + gapPx,
      offset: paddingPx + (itemWidthPx + gapPx) * index,
      index,
    }),
    [gapPx, itemWidthPx, paddingPx]
  )

  const handleScrollToIndexFailed = useCallback(
    (info: { index: number; averageItemLength: number }) => {
      listRef.current?.scrollToOffset({
        offset: paddingPx + info.averageItemLength * info.index,
        animated: false,
      })
    },
    [paddingPx]
  )

  const renderSeparator = useCallback(() => <Separator width={gapPx} />, [gapPx])

  const contentContainerStyle = useMemo(() => ({ paddingHorizontal: paddingPx }), [paddingPx])

  const useFixedLayout = data.length > SHORT_ROW_MAX

  return (
    <FlatList
      testID={testID}
      ref={listRef}
      horizontal
      data={data as T[]}
      renderItem={renderItem}
      keyExtractor={keyExtractor}
      getItemLayout={useFixedLayout ? getItemLayout : undefined}
      onScrollToIndexFailed={handleScrollToIndexFailed}
      ItemSeparatorComponent={renderSeparator}
      ListEmptyComponent={ListEmptyComponent}
      contentContainerStyle={contentContainerStyle}
      showsHorizontalScrollIndicator={false}
      style={heightPx == null ? style : [{ height: heightPx }, style]}
      initialNumToRender={useFixedLayout ? 4 : data.length}
      windowSize={3}
      maxToRenderPerBatch={useFixedLayout ? 4 : data.length}
      removeClippedSubviews={removeClippedSubviews}
    />
  )
}

const HorizontalRow = memo(HorizontalRowInner) as typeof HorizontalRowInner

export default HorizontalRow
