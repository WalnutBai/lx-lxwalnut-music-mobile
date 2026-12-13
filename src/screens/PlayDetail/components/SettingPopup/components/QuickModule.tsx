import { memo } from 'react'
import { Pressable, View } from 'react-native'

import Text from '@/components/common/Text'
import { Icon } from '@/components/common/Icon'
import { useAk } from '@/screens/Home/Views/Setting/prts/useAk'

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
    const { ak, s } = useAk()

    return (
      <Pressable
        onPress={onPress}
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel ?? label}
        style={({ pressed }) => ({
          flexGrow: 1,
          flexShrink: 1,
          flexBasis: 0,
          minWidth: 0,
          height: s(58),
          flexDirection: 'row',
          alignItems: 'center',
          gap: s(7),
          paddingHorizontal: s(12),
          paddingLeft: s(21),
          backgroundColor: pressed ? ak.accentSubtle : 'transparent',
        })}
      >
        <View
          pointerEvents="none"
          style={{
            position: 'absolute',
            left: 0,
            top: 0,
            bottom: 0,
            justifyContent: 'center',
          }}
        >
          <View
            style={{
              width: s(2),
              height: s(24),
              backgroundColor: active ? ak.accent : ak.barIdle,
            }}
          />
        </View>
        {icon ? (
          <Icon name={icon} rawSize={s(15)} color={active ? ak.accent : ak.fgSecondary} />
        ) : null}
        <Text
          size={13}
          color={ak.fgSecondary}
          numberOfLines={1}
          style={{ fontWeight: '500', flexShrink: 1 }}
        >
          {label}
        </Text>
        <View style={{ flexGrow: 1, flexShrink: 1, flexBasis: 0, minWidth: s(6) }} />
        {value ? (
          <Text
            size={10}
            color={active ? ak.accent : ak.fgSubtle}
            numberOfLines={1}
            style={{ fontFamily: 'monospace', fontWeight: '700' }}
          >
            {value}
          </Text>
        ) : null}
      </Pressable>
    )
  }
)
