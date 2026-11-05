import { memo, type ReactNode } from 'react'
import { View, StyleSheet, TouchableOpacity } from 'react-native'
import { Icon } from '@/components/common/Icon'
import ListHeaderBottomArea, {
  type ListHeaderBottomAreaProps,
} from '@/components/ListHeaderBottomArea'
import HeroWashBackground from './components/HeroWashBackground'
import { createStyle } from '@/utils/tools'
import { useSurface, useTheme } from '@/store/theme/hook'

interface DetailHeaderProps extends Omit<ListHeaderBottomAreaProps, 'panel'> {
  card: ReactNode
  panel: ReactNode
  extra?: ReactNode
  paddingTop: number
}

export const DetailHeader = memo(
  ({ card, panel, extra, paddingTop, ...bottomAreaProps }: DetailHeaderProps) => (
    <View style={styles.headerContainer}>
      <View style={[styles.headerContent, { paddingTop }]} pointerEvents="box-none">
        {card}
        <ListHeaderBottomArea {...bottomAreaProps} panel={panel} />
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
  panHandlers?: Record<string, unknown>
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
        {...(panHandlers as any)}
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
