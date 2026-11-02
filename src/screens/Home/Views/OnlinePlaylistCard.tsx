import { memo, useMemo } from 'react'
import { StyleSheet, TouchableOpacity, View } from 'react-native'
import type { GestureResponderEvent } from 'react-native'
import { Icon } from '@/components/common/Icon'
import { SvgIcon } from '@/components/common/SvgIcon'
import Text from '@/components/common/Text'
import ThemedCard from '@/components/common/ThemedCard'
import { useTheme } from '@/store/theme/hook'
import useHorizontalMode from '@/utils/hooks/useHorizontalMode'
import { useWindowSize } from '@/utils/hooks'
import { getIconSize, getPageScaleSoft, setSpText } from '@/utils/pixelRatio'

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
    const { width } = useWindowSize()

    const pageScale = useMemo(() => getPageScaleSoft(width), [width])
    const s = (size: number) => Math.round(size * pageScale)
    const si = (size: number) => Math.round(getIconSize(size) * pageScale)
    const st = (size: number) => Math.round(setSpText(size) * pageScale)

    const is3Col = columns === 3 || (columns == null && isHorizontal)

    return (
      <ThemedCard
        style={[styles.card, is3Col ? styles.horizontalCard : null, { marginBottom: s(10) }]}
        contentStyle={[styles.cardSurface, { minHeight: s(112) }]}
      >
        <TouchableOpacity
          style={[styles.button, { minHeight: s(112), padding: s(14) }]}
          onPress={onPress}
          onLongPress={onLongPress}
          delayLongPress={350}
          activeOpacity={0.72}
          accessibilityRole="button"
          accessibilityLabel={title}
        >
          <View style={[styles.cardTop, { marginBottom: s(12) }]}>
            <SvgIcon
              name={icon === 'cloud' ? 'onedrive' : icon}
              rawSize={si(24)}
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
                <Icon name="dots-vertical" rawSize={si(17)} color={theme['c-font-label']} />
              </TouchableOpacity>
            ) : showChevron ? (
              <Icon name="chevron-right" rawSize={si(17)} color={theme['c-font-label']} />
            ) : null}
          </View>
          <Text size={16} weight="600" numberOfLines={1} style={{ fontSize: st(16) }}>
            {title}
          </Text>
          {count ? (
            <Text
              size={13}
              color={theme['c-font-label']}
              style={[styles.cardMeta, { marginTop: s(5), fontSize: st(13) }]}
              numberOfLines={1}
            >
              {count}
            </Text>
          ) : null}
          {subtitle ? (
            <Text size={13} color={theme['c-font-label']} numberOfLines={1} style={{ fontSize: st(13) }}>
              {subtitle}
            </Text>
          ) : null}
        </TouchableOpacity>
      </ThemedCard>
    )
  }
)

const styles = StyleSheet.create({
  card: { width: '48%' },
  horizontalCard: { width: '31.5%' },
  cardSurface: { paddingHorizontal: 0, paddingVertical: 0 },
  button: {},
  cardTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  menuButton: {
    width: 44,
    height: 44,
    marginTop: -12,
    marginRight: -12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cardMeta: {},
})
