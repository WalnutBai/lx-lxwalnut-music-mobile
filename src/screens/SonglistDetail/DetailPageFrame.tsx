import { memo, type ReactNode } from 'react'
import { View, StyleSheet, TouchableOpacity, type GestureResponderHandlers } from 'react-native'
import { Icon } from '@/components/common/Icon'
import ListHeaderBottomArea, {
  type ListHeaderBottomAreaProps,
} from '@/components/ListHeaderBottomArea'
import DetailTopBar, { type DetailTopBarSearch } from '@/components/DetailTopBar'
import HeroWashBackground from './components/HeroWashBackground'
import { createStyle } from '@/utils/tools'
import { useSurface, useTheme } from '@/store/theme/hook'

interface DetailHeaderProps extends Omit<ListHeaderBottomAreaProps, 'panel'> {
  search?: ReactNode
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

    return (
      <View style={[styles.root, { backgroundColor: theme['c-page-base'] }]} {...panHandlers}>
        <HeroWashBackground pic={heroPic} />
        <View style={styles.container}>
          {asideSlot}
          <View style={styles.body}>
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
  searchRow: {
    flexDirection: 'row',
    height: 34,
    marginBottom: 8,
    paddingLeft: 54,
  },
})
