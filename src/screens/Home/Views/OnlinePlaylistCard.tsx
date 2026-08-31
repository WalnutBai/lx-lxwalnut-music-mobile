import { memo } from 'react'
import { StyleSheet, TouchableOpacity, View } from 'react-native'
import { Icon } from '@/components/common/Icon'
import { SvgIcon } from '@/components/common/SvgIcon'
import Text from '@/components/common/Text'
import ThemedCard from '@/components/common/ThemedCard'
import { useTheme } from '@/store/theme/hook'

interface Props {
  icon: string
  title: string
  count?: string
  subtitle?: string
  showChevron?: boolean
  onPress: () => void
}

export default memo(({ icon, title, count, subtitle, showChevron = true, onPress }: Props) => {
  const theme = useTheme()

  return (
    <ThemedCard style={styles.card} contentStyle={styles.cardSurface}>
      <TouchableOpacity
        style={styles.button}
        onPress={onPress}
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
          {showChevron ? (
            <Icon name="chevron-right" size={17} color={theme['c-font-label']} />
          ) : null}
        </View>
        <Text size={16} weight="600" numberOfLines={1}>
          {title}
        </Text>
        {count ? (
          <Text size={13} color={theme['c-font-label']} style={styles.cardMeta}>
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
})

const styles = StyleSheet.create({
  card: { width: '48%', marginBottom: 10 },
  cardSurface: { minHeight: 112, paddingHorizontal: 0, paddingVertical: 0 },
  button: { minHeight: 112, padding: 14 },
  cardTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 12,
  },
  cardMeta: { marginTop: 5 },
})
