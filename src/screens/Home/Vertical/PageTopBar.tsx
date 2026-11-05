import { memo, type ReactNode } from 'react'
import { StyleSheet, TouchableOpacity, View } from 'react-native'
import Text from '@/components/common/Text'
import { Icon } from '@/components/common/Icon'
import { useSurface, useTheme } from '@/store/theme/hook'
import { useStatusbarHeight } from '@/store/common/hook'
import { createStyle } from '@/utils/tools'
import DrawerMenuButton from './DrawerMenuButton'
import { pageTopBarHeight } from './topBar'
/*
  左上角按钮只由 `onBack` 决定（传了＝返回，没传＝汉堡）。
  这里不再 import 任何导航判断 —— 猜当前页是前两版"一改全错"的根源。
*/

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
  const handleBack = onBack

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
      {handleBack ? (
        <TouchableOpacity
          style={[
            styles.backBtn,
            { backgroundColor: surface.surface, borderColor: surface.border },
          ]}
          activeOpacity={0.6}
          onPress={handleBack}
          accessibilityRole="button"
          accessibilityLabel="返回"
        >
          <Icon name="chevron-left" size={18} color={theme['c-app-bar-font']} />
        </TouchableOpacity>
      ) : (
        <DrawerMenuButton />
      )}
      <View style={styles.titleGroup}>
        <Text size={22} color={theme['c-app-bar-font']} numberOfLines={1} style={styles.title}>
          {title}
        </Text>
        {subtitle ? (
          <Text size={13} color={theme['c-font-label']} numberOfLines={1} style={styles.subtitle}>
            {subtitle}
          </Text>
        ) : null}
      </View>
      {right ?? null}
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
  title: {
    fontWeight: '500',
    flexShrink: 1,
  },
  subtitle: {
    marginLeft: 8,
    flexShrink: 1,
  },
})
