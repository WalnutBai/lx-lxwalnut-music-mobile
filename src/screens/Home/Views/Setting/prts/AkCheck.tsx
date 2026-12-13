import { memo } from 'react'
import { Pressable, View } from 'react-native'
import { useAk } from './useAk'
import { AK_SHAPE } from './tokens'

interface Props {
  value: boolean
  onChange: (value: boolean) => void
  disabled?: boolean
  size?: number
}

export default memo(({ value, onChange, disabled = false, size = AK_SHAPE.checkSize }: Props) => {
  const { ak, s } = useAk()
  const box = s(size)

  return (
    <Pressable
      onPress={() => {
        if (!disabled) onChange(!value)
      }}
      disabled={disabled}
      accessibilityRole="checkbox"
      accessibilityState={{ checked: value, disabled }}
      hitSlop={s(8)}
      style={{ opacity: disabled ? 0.4 : 1 }}
    >
      <View
        style={{
          width: box,
          height: box,
          borderWidth: s(1),
          borderRadius: 0,
          borderColor: value ? ak.accent : ak.borderStrong,
          backgroundColor: value ? ak.accent : 'transparent',
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        {value ? (
          <View
            style={{
              width: s(size * 0.5),
              height: s(size * 0.28),
              marginTop: s(-size * 0.12),
              borderLeftWidth: s(2),
              borderBottomWidth: s(2),
              borderColor: ak.accentFg,
              transform: [{ rotate: '-45deg' }],
            }}
          />
        ) : null}
      </View>
    </Pressable>
  )
})
