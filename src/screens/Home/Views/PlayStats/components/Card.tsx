import { memo, type ReactNode } from 'react'
import { View, type StyleProp, type ViewStyle } from 'react-native'

import Text from '@/components/common/Text'
import { STATS, useStatsTokens } from './tokens'

interface Props {
  title: string
  note?: string
  desc?: string
  right?: ReactNode
  children?: ReactNode
  style?: StyleProp<ViewStyle>
}

export const SectionCard = memo(({ title, note, desc, right, children, style }: Props) => {
  const { s, c } = useStatsTokens()

  return (
    <View
      style={[
        {
          backgroundColor: c.card,
          borderRadius: s(STATS.radius),
          marginHorizontal: s(STATS.screenPad),
          marginBottom: s(STATS.gap),
          padding: s(STATS.cardPad),
        },
        style,
      ]}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', minHeight: s(STATS.icon) }}>
        <View
          style={{
            width: s(3),
            height: s(14),
            borderRadius: s(2),
            backgroundColor: c.accent,
            marginRight: s(8),
          }}
        />
        <Text
          size={STATS.title}
          color={c.fg}
          numberOfLines={1}
          style={{ fontWeight: '700', flexShrink: 1 }}
        >
          {title}
        </Text>
        {note ? (
          <Text
            size={11.5}
            color={c.fg3}
            numberOfLines={1}
            style={{ marginLeft: 'auto', paddingLeft: s(8) }}
          >
            {note}
          </Text>
        ) : null}
        {right ? (
          <View style={{ marginLeft: note ? s(8) : 'auto', paddingLeft: note ? 0 : s(8) }}>
            {right}
          </View>
        ) : null}
      </View>
      {desc ? (
        <Text
          size={12.5}
          color={c.fg3}
          style={{ marginTop: s(5), marginLeft: s(11), lineHeight: s(18) }}
        >
          {desc}
        </Text>
      ) : null}
      {children}
    </View>
  )
})

export const EmptyTip = memo(({ text }: { text: string }) => {
  const { s, c } = useStatsTokens()
  return (
    <View style={{ paddingVertical: s(22), alignItems: 'center' }}>
      <Text size={13.5} color={c.fg3}>
        {text}
      </Text>
    </View>
  )
})

export default SectionCard
