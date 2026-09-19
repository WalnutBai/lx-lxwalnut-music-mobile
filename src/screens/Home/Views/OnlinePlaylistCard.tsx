import { memo } from 'react'
import { StyleSheet, TouchableOpacity, View } from 'react-native'
import type { GestureResponderEvent } from 'react-native'
import { Icon } from '@/components/common/Icon'
import { SvgIcon } from '@/components/common/SvgIcon'
import Text from '@/components/common/Text'
import ThemedCard from '@/components/common/ThemedCard'
import { useTheme } from '@/store/theme/hook'
import useHorizontalMode from '@/utils/hooks/useHorizontalMode'

interface Props {
  icon: string
  title: string
  count?: string
  subtitle?: string
  showChevron?: boolean
  onPress: () => void
  columns?: 2 | 3
  onLongPress?: (event: GestureResponderEvent) => void
  onMenuPress?: (event: GestureResponderEvent) => void
}

export default memo(
  ({
    icon,
    title,
    count,
    subtitle,
    showChevron = true,
    columns,
    onPress,
    onLongPress,
    onMenuPress,
  }: Props) => {
    const theme = useTheme()
    const isHorizontal = useHorizontalMode()

    return (
      <ThemedCard
        style={[
          styles.card,
          columns === 3 || (columns == null && isHorizontal) ? styles.horizontalCard : null,
        ]}
        contentStyle={styles.cardSurface}
      >
        <TouchableOpacity
          style={styles.button}
          onPress={onPress}
          onLongPress={onLongPress}
          delayLongPress={350}
          activeOpacity={0.72}
          accessibilityRole="button"
          accessibilityLabel={title}
        >
          <View style={styles.cardTop}>
            <SvgIcon
              name={icon === 'cloud' ? 'onedrive' : icon}
              size={24}
              color={theme['c-primary']}
            />
            {onMenuPress ? (
              <TouchableOpacity
                accessibilityLabel={`${title}菜单`}
                accessibilityRole="button"
                hitSlop={8}
                onPress={onMenuPress}
                style={styles.menuButton}
              >
                <Icon name="dots-vertical" size={17} color={theme['c-font-label']} />
              </TouchableOpacity>
            ) : showChevron ? (
              <Icon name="chevron-right" size={17} color={theme['c-font-label']} />
            ) : null}
          </View>
          <Text size={16} weight="600" numberOfLines={1}>
            {title}
          </Text>
          {count ? (
            <Text
              size={13}
              color={theme['c-font-label']}
              style={styles.cardMeta}
              numberOfLines={1}
            >
              {count}
            </Text>
          ) : null}
          {subtitle ? (
            <Text size={13} color={theme['c-font-label']} numberOfLines={1}>
              {subtitle}
            </Text>
          ) : null}
        </TouchableOpacity>
      </ThemedCard>
    )
  }
)

const styles = StyleSheet.create({
  card: { width: '48%', marginBottom: 10 },
  horizontalCard: { width: '31.5%' },
  cardSurface: { minHeight: 112, paddingHorizontal: 0, paddingVertical: 0 },
  button: { minHeight: 112, padding: 14 },
  cardTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 12,
  },
  menuButton: {
    width: 44,
    height: 44,
    marginTop: -12,
    marginRight: -12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cardMeta: { marginTop: 5 },
})
