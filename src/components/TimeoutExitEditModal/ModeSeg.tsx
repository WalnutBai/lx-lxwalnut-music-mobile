import { Pressable, View } from 'react-native'
import Text from '@/components/common/Text'
import { useAk } from '@/screens/Home/Views/Setting/prts/useAk'

interface Props {
  afterTrack: boolean
  onChange: (afterTrack: boolean) => void
  onRestart: () => void
}

export default ({ afterTrack, onChange, onRestart }: Props) => {
  const { ak, s } = useAk()

  const cell = (
    active: boolean,
    label: string,
    en: string,
    accessibilityLabel: string,
    onPress: () => void
  ) => (
    <Pressable
      onPress={onPress}
      accessibilityRole="radio"
      accessibilityState={{ checked: active }}
      accessibilityLabel={accessibilityLabel}
      style={{
        flexGrow: 1,
        flexShrink: 1,
        flexBasis: 0,
        height: s(56),
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: active ? ak.accent : 'transparent',
      }}
    >
      {active ? (
        <View
          pointerEvents="none"
          style={{
            position: 'absolute',
            left: 0,
            top: 0,
            borderTopWidth: s(9),
            borderRightWidth: s(9),
            borderTopColor: ak.accentFg,
            borderRightColor: 'transparent',
            opacity: 0.55,
          }}
        />
      ) : null}
      <Text
        size={12}
        style={{
          color: active ? ak.accentFg : ak.fgMuted,
          fontWeight: '700',
          letterSpacing: s(0.6),
        }}
      >
        {label}
      </Text>
      <Text
        size={7}
        style={{
          marginTop: s(4),
          letterSpacing: s(1.5),
          textTransform: 'uppercase',
          color: active ? ak.accentFg : ak.fgSubtle,
          opacity: active ? 0.65 : 1,
        }}
      >
        {en}
      </Text>
    </Pressable>
  )

  return (
    <View
      accessibilityRole="toolbar"
      accessibilityLabel="关闭方式与操作"
      style={{
        flexDirection: 'row',
        borderWidth: 1,
        borderColor: ak.borderSubtle,
      }}
    >
      {cell(!afterTrack, '倒计时', 'countdown', '倒计时关闭', () => onChange(false))}
      <View style={{ width: 1, backgroundColor: ak.borderSubtle }} />
      {cell(afterTrack, '播完本曲', 'after track', '播完本曲后关闭', () => onChange(true))}
      <View style={{ width: 1, backgroundColor: ak.borderSubtle }} />
      <Pressable
        onPress={onRestart}
        accessibilityRole="button"
        accessibilityLabel="重新计时"
        style={{
          flexGrow: 1,
          flexShrink: 1,
          flexBasis: 0,
          height: s(56),
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <Text size={12} style={{ color: ak.accent, fontWeight: '700', letterSpacing: s(0.6) }}>
          重新计时
        </Text>
        <Text
          size={7}
          style={{
            marginTop: s(4),
            letterSpacing: s(1.5),
            textTransform: 'uppercase',
            color: ak.accent,
            opacity: 0.7,
          }}
        >
          restart
        </Text>
      </Pressable>
    </View>
  )
}
