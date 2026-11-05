import { memo, type ReactNode } from 'react'
import {
  View,
  StyleSheet,
  TouchableOpacity,
  type GestureResponderHandlers,
} from 'react-native'
import { Icon } from '@/components/common/Icon'
import ListHeaderBottomArea, {
  type ListHeaderBottomAreaProps,
} from '@/components/ListHeaderBottomArea'
import HeroWashBackground from './components/HeroWashBackground'
import { createStyle } from '@/utils/tools'
import { useSurface, useTheme } from '@/store/theme/hook'

interface DetailHeaderProps extends Omit<ListHeaderBottomAreaProps, 'panel'> {
  /**
   * 顶部搜索入口（`components/DetailSearchBar`）。
   * ⚠️ 2026-11-05 用户要求：四个详情页（歌单 / 榜单 / 专辑 / 歌手）都要有搜索框，
   * 且控制卡里那颗搜索按钮已删除 —— 所以它放在共用壳里，只写一次。
   */
  search?: ReactNode
  card: ReactNode
  panel: ReactNode
  extra?: ReactNode
  paddingTop: number
}

export const DetailHeader = memo(
  ({ search, card, panel, extra, paddingTop, ...bottomAreaProps }: DetailHeaderProps) => (
    <View style={styles.headerContainer}>
      <View style={[styles.headerContent, { paddingTop }]} pointerEvents="box-none">
        {search ? <View style={styles.searchRow}>{search}</View> : null}
        {card}
        {/*
          ⚠️ 2026-11-05：**强制关掉原来那条搜索行**。
          搜索已经改到顶部 `search` 插槽（真实可输入的输入框），
          这里再渲染就会出现两个搜索框（用户 2026-11-05 截图报的 bug）。
          调用方仍可以传 `showSearchBar`，但不再生效。
        */}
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
    floatingBar,
    children,
  }: DetailPageShellProps) => {
    const theme = useTheme()
    const surface = useSurface()

    return (
      <View
        style={[
          styles.root,
          { backgroundColor: pageBaseColor || theme['c-main-background'] },
        ]}
        {...panHandlers}
      >
        <HeroWashBackground pic={heroPic} />
        <View style={styles.container}>
          {asideSlot}
          <View style={styles.body}>
            {children}
            {showBackButton ? (
              <View
                style={[styles.backButtonWrap, { paddingTop: statusBarHeight }]}
                pointerEvents="box-none"
              >
                <TouchableOpacity
                  activeOpacity={0.6}
                  onPress={onBack}
                  accessibilityRole="button"
                  style={[
                    styles.backBtn,
                    { backgroundColor: surface.surface, borderColor: surface.border },
                  ]}
                >
                  <Icon name="chevron-left" size={18} color={theme['c-font']} />
                </TouchableOpacity>
              </View>
            ) : null}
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
   * 顶部搜索行：高度**与返回键直径同值 34**、左边留出返回键 12 + 34 + 8 间距，
   * 且调用方的 `paddingTop` 与返回键的 `paddingTop` 取同一个 `statusBarHeight` ——
   * 三个量对上之后两者顶边齐平、中线也齐平（2026-11-05 用户：「看你有没有给我对齐」）。
   */
  searchRow: {
    flexDirection: 'row',
    height: 34,
    marginBottom: 10,
    paddingLeft: 54,
  },
  backButtonWrap: {
    position: 'absolute',
    top: 0,
    left: 0,
    zIndex: 10,
    paddingLeft: 12,
    paddingBottom: 8,
  },
  backBtn: {
    width: 34,
    height: 34,
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
  },
})
