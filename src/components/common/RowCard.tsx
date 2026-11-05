import { memo, type ReactNode } from 'react'
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native'
import { useSurface } from '@/store/theme/hook'

/**
 * 「每行一张卡」的卡片外壳 —— **全项目只有这一份几何**。
 *
 * 用户 2026-11-05：「给每个专辑都套上同等的卡片……同等的卡片统一管理」。
 * 所以榜单歌曲行、歌单歌曲行、歌手详情里的专辑行全部用这个组件 + 下面三个常量，
 * 不许再各写一套 `borderRadius / borderWidth / paddingHorizontal`。
 *
 * 结构固定为「行槽（间隙）→ 卡片（面/边/圆角）→ 内容」：
 * - `gap`：相邻两行之间的总间隙，行槽上下各分 `gap / 2`；
 * - `insetX`：卡片左右内缩（行槽的水平内边距）；
 * - `radius`：卡片圆角。
 *
 * ⚠️ 卡片高度**不由本组件决定**（`flex: 1` 撑满行槽）：调用方的行槽高度必须与
 * `getItemLayout` 用的行高一致，否则长列表滚动会漂。
 */
export const ROW_CARD = {
  radius: 7,
  gap: 7,
  insetX: 6.6,
} as const

export interface RowCardProps {
  children?: ReactNode
  /** 卡面覆盖（面/描边/hover 态由调用方按需覆盖） */
  style?: StyleProp<ViewStyle>
}

export default memo(({ children, style }: RowCardProps) => {
  const surface = useSurface()

  return (
    <View
      style={[
        styles.card,
        { backgroundColor: surface.surface, borderColor: surface.border },
        style,
      ]}
    >
      {children}
    </View>
  )
})

RowCard.displayName = 'RowCard'

const styles = StyleSheet.create({
  card: {
    flex: 1,
    borderRadius: ROW_CARD.radius,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
  },
})
