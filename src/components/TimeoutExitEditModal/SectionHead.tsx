import { View } from 'react-native'
import Text from '@/components/common/Text'
import { useAk } from '@/screens/Home/Views/Setting/prts/useAk'

interface Props {
  index: string
  title: string
  en: string
  count: string
}

export default ({ index, title, en, count }: Props) => {
  const { ak, s } = useAk()

  return (
    <View
      accessibilityRole="header"
      accessibilityLabel={`${index} ${title}`}
      style={{
        height: s(24),
        marginTop: s(12),
        marginBottom: s(6),
        paddingLeft: s(6),
        paddingRight: s(6),
        flexDirection: 'row',
        alignItems: 'center',
        backgroundColor: ak.borderSubtle,
      }}
    >
      <Text size={9} style={{ width: s(17), color: ak.accent, opacity: 0.85 }}>
        {index}
      </Text>
      <Text
        size={11}
        style={{ color: ak.fgMuted, fontWeight: '800', letterSpacing: s(1), marginRight: s(7) }}
      >
        {title}
      </Text>
      <Text
        size={8}
        style={{
          color: ak.fgSubtle,
          letterSpacing: s(1.3),
          textTransform: 'uppercase',
          marginRight: s(7),
        }}
      >
        {en}
      </Text>
      <View
        style={{
          flexGrow: 1,
          flexShrink: 1,
          flexBasis: 0,
          height: 1,
          backgroundColor: ak.borderSubtle,
        }}
      />
      <Text size={8.5} style={{ marginLeft: s(7), color: ak.fgSubtle, letterSpacing: s(0.8) }}>
        {count}
      </Text>
    </View>
  )
}
