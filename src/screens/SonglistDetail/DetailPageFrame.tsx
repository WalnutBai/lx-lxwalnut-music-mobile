import { memo, type ReactNode } from 'react'
import {
  View,
  StyleSheet,
  TouchableOpacity,
  type GestureResponderHandlers,
  type LayoutChangeEvent,
} from 'react-native'
import { Icon } from '@/components/common/Icon'
import ListHeaderBottomArea, {
  type ListHeaderBottomAreaProps,
} from '@/components/ListHeaderBottomArea'
import DetailTopBar, { type DetailTopBarSearch } from '@/components/DetailTopBar'
import HeroWashBackground from './components/HeroWashBackground'
import { createStyle } from '@/utils/tools'
import { useSurface, useTheme } from '@/store/theme/hook'
import { oscLog } from '@/utils/debugOscillation'

interface DetailHeaderProps extends Omit<ListHeaderBottomAreaProps, 'panel'> {
  /**
   * 顶部搜索框插槽。**故意不叫 `search`** —— 基类 `ListHeaderBottomAreaProps` 里已经有一个
   * `search`（boolean，控制旧搜索行显隐），同名会让接口继承冲突。
   */
  search?: ReactNode
  /**
   * 搜索框已经固定到页面顶层（`DetailPageShell` 的 `search`）时，这里只留一个**占位行**，
   * 避免列表第一行被浮在上面的搜索框盖住。
   */
  searchSpacer?: boolean
  card: ReactNode
  panel: ReactNode
  extra?: ReactNode
  paddingTop: number
}

export const DetailHeader = memo(
  ({
    search,
    searchSpacer = false,
    card,
    panel,
    extra,
    paddingTop,
    ...bottomAreaProps
  }: DetailHeaderProps) => (
    <View style={styles.headerContainer}>
      <View style={[styles.headerContent, { paddingTop }]} pointerEvents="box-none">
        {search ? (
          <View style={styles.searchRow}>{search}</View>
        ) : searchSpacer ? (
          <View style={styles.searchRow} />
        ) : null}
        {card}
        <ListHeaderBottomArea {...bottomAreaProps} showSearchBar={false} panel={panel} />
        {extra ? <View style={styles.extraArea}>{extra}</View> : null}
      </View>
    </View>
  )
)

DetailHeader.displayName = 'DetailHeader'

interface DetailPageShellProps {
  pageBaseColor?: string
  heroPic?: string
  statusBarHeight: number
  onBack?: () => void
  showBackButton?: boolean
  panHandlers?: GestureResponderHandlers
  asideSlot?: ReactNode
  /**
   * 顶部固定搜索条（与返回键同一行，绝对定位，不随列表滚动）。
   * 内部统一由 `components/DetailTopBar` 渲染 —— 所有详情页共用那一份。
   * 配合 `DetailHeader` 的 `searchSpacer` 使用（列表头部留出同高占位）。
   */
  search?: DetailTopBarSearch
  floatingBar?: ReactNode
  children: ReactNode
}

export const DetailPageShell = memo(
  ({
    pageBaseColor,
    heroPic,
    statusBarHeight,
    onBack,
    showBackButton = false,
    panHandlers,
    asideSlot,
    search,
    floatingBar,
    children,
  }: DetailPageShellProps) => {
    const theme = useTheme()
    const surface = useSurface()

    const handleShellLayout = (e: LayoutChangeEvent) => {
      const { width, height, x, y } = e.nativeEvent.layout
      oscLog('detail-shell-layout', {
        x: Math.round(x),
        y: Math.round(y),
        width: Math.round(width),
        height: Math.round(height),
        hasAside: Boolean(asideSlot),
      })
    }

    return (
      <View
        style={[
          styles.root,
          /*
            ⚠️ 2026-11-12 「进歌单整页变深紫」。
            原来这里是 `pageBaseColor`（从**封面取色**算出来的主色，飙升榜封面是紫色）
            压在整页上 —— 于是同一个主题，首页是浅色、歌单是深紫。
            背景必须只跟主题走，不跟封面取色走。
          */
          { backgroundColor: theme['c-page-base'] },
        ]}
        onLayout={handleShellLayout}
        {...panHandlers}
      >
        <HeroWashBackground pic={heroPic} />
        <View style={styles.container}>
          {asideSlot}
          <View style={styles.body}>
            {/*
              ⚠️ 2026-11-12 用户要求「套用首页顶栏的代码」：
              首页顶栏参与布局（不是悬浮层），列表在它下面独立滚动，内容永远滚不到它底下。
              这里照做：顶部条放在 `children` **之前**，占正常文档流；列表在 bodyContent 里滚动。
            */}
            {showBackButton || search ? (
              <DetailTopBar
                statusBarHeight={statusBarHeight}
                onBack={showBackButton ? onBack : undefined}
                search={search}
              />
            ) : null}
            <View style={styles.bodyContent}>{children}</View>
          </View>
        </View>
        {floatingBar}
      </View>
    )
  }
)

DetailPageShell.displayName = 'DetailPageShell'

const styles = createStyle({
  root: {
    flex: 1,
  },
  container: {
    flex: 1,
    flexDirection: 'row',
    position: 'relative',
  },
  body: {
    flex: 1,
    position: 'relative',
  },
  bodyContent: {
    flex: 1,
  },
  headerContainer: {
    width: '100%',
  },
  headerContent: {
    width: '100%',
    paddingHorizontal: 9,
    paddingBottom: 10,
  },
  extraArea: {
    marginTop: 10,
  },
  /**
   * 列表头部的占位行：高度与 `DetailTopBar` 完全一致（34），
   * 下边距也用同一个 8（`DetailTopBar.wrap.paddingBottom`），
   * 这样“固定条盖住的高度”与“占位让出的高度”逐像素相等，三个页面都一样。
   */
  searchRow: {
    flexDirection: 'row',
    height: 34,
    marginBottom: 8,
    paddingLeft: 54,
  },
})
