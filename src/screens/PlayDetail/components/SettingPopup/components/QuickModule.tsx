import { memo } from 'react'
import { Pressable, View } from 'react-native'

import Text from '@/components/common/Text'
import { Icon } from '@/components/common/Icon'
import { useAk } from '@/screens/Home/Views/Setting/prts/useAk'

interface Props {
  icon?: string
  label: string
  labelEn?: string
  value?: string
  active?: boolean
  onPress?: () => void
  accessibilityLabel?: string
}

export default memo(
  ({ icon, label, labelEn, value, active = false, onPress, accessibilityLabel }: Props) => {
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
          height: s(64),
          justifyContent: 'center',
          gap: s(6),
          paddingHorizontal: s(12),
          backgroundColor: pressed
            ? ak.accentSubtle
            : active
              ? ak.accentSubtle
              : 'transparent',
        })}
      >
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: s(6) }}>
          {icon ? (
            <Icon name={icon} rawSize={s(18)} color={active ? ak.accent : ak.fgMuted} />
          ) : null}
          <View style={{ flexGrow: 1, flexShrink: 1, flexBasis: 0 }} />
          {value ? (
            <Text
              size={11}
              color={active ? ak.accent : ak.fgMuted}
              numberOfLines={1}
              style={{ fontFamily: 'monospace', fontWeight: '700' }}
            >
              {value}
            </Text>
          ) : null}
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: s(6) }}>
          <Text
            size={13}
            color={active ? ak.accent : ak.fg}
            numberOfLines={1}
            style={{ fontWeight: '500', flexShrink: 1 }}
          >
            {label}
          </Text>
          {labelEn ? (
            <Text
              size={8}
              color={ak.fgSubtle}
              numberOfLines={1}
              style={{
                flexShrink: 1,
                fontFamily: 'monospace',
                fontWeight: '700',
                letterSpacing: s(8) * 0.14,
                textTransform: 'uppercase',
              }}
            >
              {labelEn}
            </Text>
          ) : null}
        </View>
      </Pressable>
    )
  }
)
