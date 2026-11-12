import { memo } from 'react'
import { View } from 'react-native'
import DetailSearchBar from '@/components/DetailSearchBar'
import DetailBackButton from '@/components/DetailBackButton'
import { createStyle } from '@/utils/tools'

/** 顶部条本体高度（不含状态栏）：返回键/搜索框 34 + 上下留白 */
export const DETAIL_TOP_BAR_HEIGHT = 42

export interface DetailTopBarSearch {
  placeholder: string
  value: string
  onChangeText: (text: string) => void
  /** 搜索框右侧附加内容（目前没用，预留给“多选/更多”这类操作） */
  right?: React.ReactNode
}

export interface DetailTopBarProps {
  statusBarHeight: number
  onBack?: () => void
  search?: DetailTopBarSearch
  /**
   * 没有 `onBack`（返回键由外层的 `DetailPageShell` 渲染）时，
   * 用这个开关在左侧补一个 34 宽的**占位**，保证搜索框与有返回键时的位置完全一致。
   */
  backPlaceholder?: boolean
}

/**
 * 详情页顶部操作条：**唯一实现**（圆返回键 + 搜索框）。
 *
 * ⚠️ 2026-11-12 用户要求「套用首页顶栏的代码」：
 * 首页顶栏（`Home/Vertical/Header.tsx`）**不设背景色**，它参与布局（不是悬浮层），
 * 颜色自然等于页面自己的背景（主题色 / hero 模糊图），列表在它下面独立滚动。
 *
 * 这里照同一套：**不加任何背景**，只在布局里占位。
 * 之前给它塞 `c-main-background` 导致深色主题下顶部变成纯黑、和页面别的区域不是一个色调。
 */
export default memo(
  ({ statusBarHeight, onBack, search, backPlaceholder = false }: DetailTopBarProps) => {
    return (
      <View style={[styles.wrap, { paddingTop: statusBarHeight }]} pointerEvents="box-none">
        <View style={styles.row} pointerEvents="box-none">
          {onBack ? (
            <View style={styles.backSlot}>
              <DetailBackButton onPress={onBack} />
            </View>
          ) : backPlaceholder ? (
            <View style={styles.backPlaceholder} />
          ) : null}
          {search ? (
            <View style={styles.searchWrap}>
              <DetailSearchBar
                placeholder={search.placeholder}
                value={search.value}
                onChangeText={search.onChangeText}
              />
              {search.right}
            </View>
          ) : null}
        </View>
      </View>
    )
  }
)

const styles = createStyle({
  wrap: {
    paddingHorizontal: 12,
    paddingBottom: 8,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    height: 34,
  },
  backSlot: {
    marginRight: 8,
  },
  backPlaceholder: {
    width: 34,
    height: 34,
    marginRight: 8,
  },
  searchWrap: {
    flex: 1,
    height: 34,
  },
})
