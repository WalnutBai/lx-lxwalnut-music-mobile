import { memo } from 'react'
import { View, type StyleProp, type ViewStyle } from 'react-native'

import Text from '@/components/common/Text'
import { getQualityBadgeText, QUALITY_COLORS } from '@/utils/qualityBadge'
import { useI18n, type Message } from '@/lang'
import { hexAlpha } from './format'
import { useStatsTokens } from './tokens'

interface PillProps {
  text: string
  color: string
  style?: StyleProp<ViewStyle>
}

export const Pill = memo(({ text, color, style }: PillProps) => {
  const { s } = useStatsTokens()
  return (
    <View
      style={[
        {
          flexShrink: 0,
          borderRadius: s(3),
          paddingHorizontal: s(4),
          paddingVertical: s(3),
          backgroundColor: hexAlpha(color, 0.16),
        },
        style,
      ]}
    >
      <Text size={10.5} color={color} numberOfLines={1} style={{ fontWeight: '600', lineHeight: s(14) }}>
        {text}
      </Text>
    </View>
  )
})

export const QualityPill = memo(({ quality }: { quality?: string | null }) => {
  const t = useI18n()
  if (!quality) return null
  return (
    <Pill
      text={getQualityBadgeText(quality, (key) => t(key as keyof Message))}
      color={QUALITY_COLORS[quality] ?? '#94A3B8'}
    />
  )
})
