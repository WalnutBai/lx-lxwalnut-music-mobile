import { memo } from 'react'
import { TouchableOpacity, View, type StyleProp, type ViewStyle } from 'react-native'

import Text from '@/components/common/Text'
import { Icon } from '@/components/common/Icon'
import { useTheme } from '@/store/theme/hook'
import { createStyle } from '@/utils/tools'
import { FONT, PAGE } from '@/theme/sectionMetrics'

interface Props {
  title: string
  subtitle?: string
  actionLabel?: string
  onPressAction?: () => void
  trailing?: string
  style?: StyleProp<ViewStyle>
}

export default memo(({ title, subtitle, actionLabel, onPressAction, trailing, style }: Props) => {
  const theme = useTheme()

  const action = actionLabel ? (
    <>
      <Text size={FONT.sectionAction} color={theme['c-primary-font']} numberOfLines={1}>
        {actionLabel}
      </Text>
      <Icon name="chevron-right" size={FONT.sectionAction} color={theme['c-primary-font']} />
    </>
  ) : trailing ? (
    <Text
      size={FONT.sectionAction}
      color={theme['c-primary-font']}
      numberOfLines={1}
      style={styles.trailing}
    >
      {trailing}
    </Text>
  ) : null

  const content = (
    <>
      <Text size={FONT.sectionTitle} color={theme['c-primary-font']} numberOfLines={1}>
        {title}
      </Text>
      {subtitle ? (
        <Text
          size={FONT.sectionAction}
          color={theme['c-primary-font']}
          numberOfLines={1}
          style={styles.subtitle}
        >
          {subtitle}
        </Text>
      ) : null}
      <View style={styles.spacer} />
      {action}
    </>
  )

  if (!actionLabel || !onPressAction) {
    return <View style={[styles.container, style]}>{content}</View>
  }

  return (
    <TouchableOpacity style={[styles.container, style]} activeOpacity={0.6} onPress={onPressAction}>
      {content}
    </TouchableOpacity>
  )
})

const styles = createStyle({
  container: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: PAGE.sectionTitleGap,
  },
  subtitle: {
    marginLeft: 8,
    opacity: 0.6,
  },
  trailing: {
    opacity: 0.6,
  },
  spacer: {
    flex: 1,
  },
})
