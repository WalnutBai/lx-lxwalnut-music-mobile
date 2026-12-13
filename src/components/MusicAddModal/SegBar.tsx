import { Pressable, StyleSheet, View } from 'react-native'
import Text from '@/components/common/Text'
import { useSurface, useTheme } from '@/store/theme/hook'
import { scaleSizeW } from '@/utils/pixelRatio'

export default ({
  options,
  activeId,
  onSelect,
}: {
  options: readonly { readonly id: string; readonly label: string }[]
  activeId: string
  onSelect: (id: string) => void
  size?: 'sm' | 'lg'
  stretch?: boolean
  disabled?: boolean
}) => {
  const theme = useTheme()
  const surface = useSurface()

  return (
    <View
      style={{
        flexDirection: 'row',
        borderWidth: StyleSheet.hairlineWidth,
        borderColor: surface.border,
      }}
    >
      {options.map((option, index) => {
        const active = option.id === activeId
        return (
          <Pressable
            key={option.id}
            onPress={() => {
              onSelect(option.id)
            }}
            accessibilityRole="button"
            accessibilityState={{ selected: active }}
            style={{
              flexGrow: 1,
              flexShrink: 1,
              flexBasis: 0,
              height: scaleSizeW(34),
              alignItems: 'center',
              justifyContent: 'center',
              backgroundColor: active ? theme['c-primary'] : 'transparent',
              borderLeftWidth: index === 0 ? 0 : StyleSheet.hairlineWidth,
              borderLeftColor: surface.border,
            }}
          >
            <Text
              size={12}
              numberOfLines={1}
              style={{
                color: active ? theme['c-primary-font'] : theme['c-font-label'],
                fontWeight: active ? '700' : '400',
              }}
            >
              {option.label}
            </Text>
          </Pressable>
        )
      })}
    </View>
  )
}
