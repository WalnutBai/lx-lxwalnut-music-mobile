import { memo, type ReactNode } from 'react'
import { View, type StyleProp, type ViewStyle } from 'react-native'
import Text from '@/components/common/Text'
import { useAk } from '@/screens/Home/Views/Setting/prts/useAk'
import { HAIR, Latin } from './AkBits'

interface CardProps {
  latin: string
  title: string
  right?: ReactNode
  children: ReactNode
  style?: StyleProp<ViewStyle>
  bodyStyle?: StyleProp<ViewStyle>
}

export default memo(({ latin, title, right, children, style, bodyStyle }: CardProps) => {
  const { ak, s } = useAk()

  return (
    <View
      style={[
        {
          borderWidth: HAIR,
          borderColor: ak.borderStrong,
          backgroundColor: ak.surface,
          overflow: 'hidden',
        },
        style,
      ]}
    >
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          paddingHorizontal: s(9),
          paddingVertical: s(6),
          borderBottomWidth: HAIR,
          borderBottomColor: ak.borderSubtle,
        }}
      >
        <View style={{ width: s(2), height: s(10), backgroundColor: ak.accent }} />
        <Latin size={8} color={ak.accent} style={{ marginLeft: s(7) }}>
          {latin}
        </Latin>
        <Text
          size={11}
          color={ak.fg}
          numberOfLines={1}
          style={{ marginLeft: s(7), fontWeight: '600', letterSpacing: s(11) * 0.05 }}
        >
          {title}
        </Text>
        <View style={{ flex: 1 }} />
        {right ?? null}
      </View>
      <View style={[{ padding: s(8) }, bodyStyle]}>{children}</View>
    </View>
  )
})

export const EmptyTip = memo(({ text }: { text: string }) => {
  const { ak, s } = useAk()
  return (
    <View style={{ paddingVertical: s(22), alignItems: 'center' }}>
      <Text size={12} color={ak.fgMuted}>
        {text}
      </Text>
    </View>
  )
})
