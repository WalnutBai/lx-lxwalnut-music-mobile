import { memo } from 'react'
import { Pressable, View } from 'react-native'

import Text from '@/components/common/Text'
import { Icon } from '@/components/common/Icon'
import { useSheetPalette } from '@/components/common/menu/sheetKit'

interface Props {
  icon?: string
  label: string
  value?: string
  active?: boolean
  onPress?: () => void
  accessibilityLabel?: string
}

export default memo(
  ({ icon, label, value, active = false, onPress, accessibilityLabel }: Props) => {
    const { s, palette } = useSheetPalette()

    return (
      <Pressable
        onPress={onPress}
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel ?? label}
        style={({ pressed }) => ({
          width: '100%',
          height: s(46),
          flexDirection: 'row',
          alignItems: 'center',
          gap: s(7),
          paddingHorizontal: s(14),
          opacity: pressed ? 0.6 : 1,
        })}
      >
        {icon ? (
          <Icon name={icon} rawSize={s(15)} color={active ? palette.accent : palette.fg2} />
        ) : null}
        <Text
          size={14}
          color={active ? palette.accent : palette.fg}
          numberOfLines={1}
          style={{ flexShrink: 1 }}
        >
          {label}
        </Text>
        <View style={{ flexGrow: 1, minWidth: s(6) }} />
        {value ? (
          <Text size={12} color={active ? palette.accent : palette.fg2} numberOfLines={1}>
            {value}
          </Text>
        ) : null}
      </Pressable>
    )
  }
)
