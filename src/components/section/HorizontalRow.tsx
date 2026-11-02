import { memo, useCallback, useMemo } from 'react'
import {
  FlatList,
  View,
  type ListRenderItem,
  type StyleProp,
  type ViewStyle,
} from 'react-native'

import { scaleSizeH, scaleSizeW } from '@/utils/pixelRatio'
import { PAGE } from '@/theme/sectionMetrics'


export interface HorizontalRowProps<T> {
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
}: HorizontalRowProps<T>) {
  const itemWidthPx = scaleSizeW(itemWidth)
  const gapPx = scaleSizeW(gap)
  const paddingPx = scaleSizeW(contentPaddingHorizontal)
  const heightPx = itemHeight == null ? undefined : scaleSizeH(itemHeight)

  const getItemLayout = useCallback(
    (_data: ArrayLike<T> | null | undefined, index: number) => ({
      length: itemWidthPx + gapPx,
      offset: paddingPx + (itemWidthPx + gapPx) * index,
      index,
    }),
    [gapPx, itemWidthPx, paddingPx]
  )

  const renderSeparator = useCallback(() => <Separator width={gapPx} />, [gapPx])

  const contentContainerStyle = useMemo(
    () => ({ paddingHorizontal: paddingPx }),
    [paddingPx]
  )

  const useFixedLayout = data.length > SHORT_ROW_MAX

  return (
    <FlatList
      testID={testID}
      horizontal
      data={data as T[]}
      renderItem={renderItem}
      keyExtractor={keyExtractor}
      getItemLayout={useFixedLayout ? getItemLayout : undefined}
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
