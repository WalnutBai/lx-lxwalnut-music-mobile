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

/**
 * 横向懒加载行 —— 下游 `LazyRow` 在上游的**唯一**等价物。
 *
 * ## 为什么它是公共件而不是各页自己写
 * 2026-10-30 实测：上游全仓 `<FlatList horizontal` 命中 **0**，五屏的横向行清一色
 * `ScrollView + map`（全量渲染）。下游首页一处就有 9 个 `LazyRow`
 * （`HomeFeedContent.kt:631/701/812/839/1169/1221/1282`…）。六个域各自复刻会长出六套
 * 卡片度量 + 六套横滑实现，「1:1」只能停在视觉层面。管理员据此下了禁令：
 * **任何域不许再自己写 `ScrollView + map` 的横滑行。**
 *
 * ## 三个必须遵守的输入约定
 * 1. **宽高传下游 dp 原值**（`theme/sectionMetrics` 的 `CARD.*`），换算在这里做。
 *    调用方若先自己 `scaleSizeW` 再传，会二次缩放，且 `getItemLayout` 的 offset 一起错
 *    —— 表现为「横滑到底位置对不上」，很难查。
 * 2. **卡宽必须固定**（`itemWidth` 是数字，不是百分比）。`getItemLayout` 靠它算出
 *    每个单元的 offset，从而免测量直接跳转；百分比宽度会让这一层退化成逐项测量。
 * 3. **`renderItem` 与 `keyExtractor` 必须是稳定引用**（`useCallback`，或提到组件外）。
 *    传内联箭头会让每次父级重渲染都换一次渲染函数，虚拟化的收益立刻消失。
 *
 * ## 与 `ScrollView + map` 的差别（写在这里免得被当成等价替换）
 * - 单元数量少（≤5）时两者差别不大；数量多、或行数多（一屏多个横滑区块）时，
 *   `ScrollView + map` 会把**所有**单元在首帧全部建出来，这是上游首页首屏慢的直接原因。
 * - 但 `FlatList` 有固定的容器测量与空态开销，单行只有 2~3 个单元时不比 `map` 便宜，
 *   这种场景直接写死几个 `View` 也合理 —— 判断标准是「单元数量是否会随数据变」。
 *
 * ## 不接 Dock 滚动折叠（结构性禁止，不是待办）
 * 本组件是全仓唯一的横向虚拟化行，而**横向滚动不是纵向折叠信号**：把它接上
 * `useDockCompact` 的 `useDockScrollHandler`（`screens/Home/Vertical/useDockCompact.tsx`），
 * 用户左右滑一行卡片就会把 Dock 折起来。所以本组件**不接受、也不转发 `onScroll`**；
 * 折叠只由页面自己的**纵向**列表接入。要接就接到纵向 `FlatList` 上，别加到这个文件的 props 里。
 */

export interface HorizontalRowProps<T> {
  data: readonly T[]
  renderItem: ListRenderItem<T>
  /** 单元宽（下游 dp 原值） */
  itemWidth: number
  /** 单元高（下游 dp 原值）。不传则行高由内容撑开，但会牺牲 `getItemLayout` 的稳定性 */
  itemHeight?: number
  /** 单元间距（下游 dp 原值），默认 `PAGE.rowGap` = 10 */
  gap?: number
  /** 行首尾内边距（下游 dp 原值），默认 `PAGE.paddingH` = 12 */
  contentPaddingHorizontal?: number
  keyExtractor: (item: T, index: number) => string
  /** 空数据时渲染（默认什么都不渲染，不留空白高度） */
  ListEmptyComponent?: React.ComponentType<unknown> | React.ReactElement | null
  /** 离屏裁剪。Android 横向 + transform 场景有已知裁切问题，默认关闭；确认无副作用再开 */
  removeClippedSubviews?: boolean
  style?: StyleProp<ViewStyle>
  testID?: string
}

const Separator = memo(({ width }: { width: number }) => <View style={{ width }} />)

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

  /*
    getItemLayout：offset 必须把行首内边距算进去，否则 scrollToIndex 会整体偏一个 padding，
    越往后偏得越多。length 含 gap，与下面 ItemSeparatorComponent 的宽度严格对应。
  */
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

  return (
    <FlatList
      testID={testID}
      horizontal
      // readonly → FlatList 要可变数组签名，这里不改调用方数据，仅类型断言
      data={data as T[]}
      renderItem={renderItem}
      keyExtractor={keyExtractor}
      getItemLayout={getItemLayout}
      ItemSeparatorComponent={renderSeparator}
      ListEmptyComponent={ListEmptyComponent}
      contentContainerStyle={contentContainerStyle}
      showsHorizontalScrollIndicator={false}
      style={heightPx == null ? style : [{ height: heightPx }, style]}
      /*
        虚拟化旋钮（数值是保守档，不必再调）：
        - initialNumToRender：一屏横向行肉眼可见最多 3~4 个单元；
        - windowSize：横向滚动很快，留 3 屏缓冲够用；
        - maxToRenderPerBatch：与可见数同量级，避免一次性建太多单元又立刻回收；
        - removeClippedSubviews：默认关（见 prop 注释）。
      */
      initialNumToRender={4}
      windowSize={3}
      maxToRenderPerBatch={4}
      removeClippedSubviews={removeClippedSubviews}
    />
  )
}

/** 泛型经 memo 会丢，这里用断言把签名保住，调用点仍然是 `HorizontalRow<Foo>` 的推导体验 */
const HorizontalRow = memo(HorizontalRowInner) as typeof HorizontalRowInner

export default HorizontalRow
