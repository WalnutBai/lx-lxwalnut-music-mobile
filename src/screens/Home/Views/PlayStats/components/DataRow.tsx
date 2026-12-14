import { memo, type ReactNode } from 'react'
import { Pressable, View, type StyleProp, type ViewStyle } from 'react-native'

import Text from '@/components/common/Text'
import { STATS, useStatsTokens } from './tokens'

interface Props {
  title: string
  subtitle?: string
  index?: number
  label?: string
  meta?: ReactNode
  trailing?: ReactNode
  danger?: boolean
  onPress?: () => void
  style?: StyleProp<ViewStyle>
}

export const DataRow = memo(
  ({ title, subtitle, index, label, meta, trailing, danger = false, onPress, style }: Props) => {
    const { s, c } = useStatsTokens()
    const rowStyle: ViewStyle = {
      minHeight: s(STATS.rowH),
      flexDirection: 'row',
      alignItems: 'center',
      gap: s(8),
      borderRadius: s(8),
      marginHorizontal: -s(6),
      paddingHorizontal: s(6),
    }

    const content = (
      <>
        {label ? (
          <Text size={13.5} color={c.fg3} numberOfLines={1} style={{ width: s(62), flexShrink: 0 }}>
            {label}
          </Text>
        ) : null}
        {index != null ? (
          <Text
            size={13.5}
            color={index < 3 ? c.accentFg : c.fg3}
            numberOfLines={1}
            style={{
              width: s(24),
              flexShrink: 0,
              fontVariant: ['tabular-nums'],
              fontWeight: index < 3 ? '700' : '400',
            }}
          >
            {index + 1}
          </Text>
        ) : null}
        <View style={{ flexGrow: 1, flexShrink: 1, flexBasis: 0, minWidth: 0 }}>
          <Text size={14.5} color={danger ? c.danger : c.fg} numberOfLines={1}>
            {title}
          </Text>
          {subtitle || meta ? (
            <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: s(2), minWidth: 0 }}>
              {subtitle ? (
                <Text
                  size={11.5}
                  color={c.fg3}
                  numberOfLines={1}
                  style={{ flexShrink: 1, maxWidth: s(160) }}
                >
                  {subtitle}
                </Text>
              ) : null}
              {meta ? <View style={{ marginLeft: s(6) }}>{meta}</View> : null}
            </View>
          ) : null}
        </View>
        {trailing ? (
          <View style={{ marginLeft: 'auto', paddingLeft: s(8), alignItems: 'flex-end' }}>
            {trailing}
          </View>
        ) : null}
      </>
    )

    if (!onPress) return <View style={[rowStyle, style]}>{content}</View>

    return (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={title}
        onPress={onPress}
        style={({ pressed }) => [rowStyle, pressed && { backgroundColor: c.press }, style]}
      >
        {content}
      </Pressable>
    )
  }
)
