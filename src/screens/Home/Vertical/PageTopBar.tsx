import { memo, type ReactNode } from 'react'
import { StyleSheet, TouchableOpacity, View } from 'react-native'
import Text from '@/components/common/Text'
import { Icon } from '@/components/common/Icon'
import { useSurface, useTheme } from '@/store/theme/hook'
import { useStatusbarHeight } from '@/store/common/hook'
import { useSettingValue } from '@/store/setting/hook'
import { createStyle } from '@/utils/tools'
import { useHorizontalMode } from '@/utils/hooks'
import DrawerMenuButton from './DrawerMenuButton'
import { pageTopBarHeight } from './topBar'


const BAR_PADDING_LEFT = 12
const TITLE_GAP = 7

interface Props {
  title: string
  subtitle?: string
  right?: ReactNode
  onBack?: () => void
}

export default memo(({ title, subtitle, right, onBack }: Props) => {
  const theme = useTheme()
  const surface = useSurface()
  const statusBarHeight = useStatusbarHeight()
  const isRight = useSettingValue('common.drawerLayoutPosition') === 'right'
  const isHorizontalMode = useHorizontalMode()
  /*
    First-level pages (home / search / leaderboard / local / drive / mine) open the sidebar
    from the title too, not only from the round button. Tool pages (download / plugin / theme
    / settings) and sub pages all pass `onBack`, so a tap on their title keeps meaning
    "back"; landscape has no drawer to open at all.
  */
  const titleOpensMenu = !onBack && !isHorizontalMode

  const navButton = onBack ? (
    <TouchableOpacity
      style={[styles.backBtn, { backgroundColor: surface.surface, borderColor: surface.border }]}
      activeOpacity={0.6}
      onPress={onBack}
      accessibilityRole="button"
      accessibilityLabel="返回"
    >
      <Icon name="chevron-left" size={18} color={theme['c-app-bar-font']} />
    </TouchableOpacity>
  ) : (
    <DrawerMenuButton />
  )

  const titleContent = (
    <>
      <Text size={22} color={theme['c-app-bar-font']} numberOfLines={1} style={styles.title}>
        {title}
      </Text>
      {subtitle ? (
        <Text size={13} color={theme['c-font-label']} numberOfLines={1} style={styles.subtitle}>
          {subtitle}
        </Text>
      ) : null}
    </>
  )

  const titleGroup = titleOpensMenu ? (
    <TouchableOpacity
      style={[styles.titleGroup, isRight ? styles.titleGroupRight : null]}
      activeOpacity={0.6}
      onPress={() => global.app_event.changeMenuVisible(true)}
      accessibilityRole="button"
      accessibilityLabel={title}
    >
      {titleContent}
    </TouchableOpacity>
  ) : (
    <View style={[styles.titleGroup, isRight ? styles.titleGroupRight : null]}>{titleContent}</View>
  )

  return (
    <View
      style={[
        styles.bar,
        {
          height: pageTopBarHeight() + statusBarHeight,
          paddingTop: statusBarHeight,
        },
      ]}
    >
      {isRight ? titleGroup : navButton}
      {isRight ? (right ?? null) : titleGroup}
      {isRight ? navButton : (right ?? null)}
    </View>
  )
})

const styles = createStyle({
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingLeft: BAR_PADDING_LEFT,
    paddingRight: 12,
  },
  backBtn: {
    width: 34,
    height: 34,
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
    marginHorizontal: 2,
  },
  titleGroup: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'baseline',
    marginLeft: TITLE_GAP,
  },
  titleGroupRight: {
    marginLeft: 0,
    marginRight: 12,
  },
  title: {
    fontWeight: '500',
    flexShrink: 1,
  },
  subtitle: {
    marginLeft: 8,
    flexShrink: 1,
  },
})
