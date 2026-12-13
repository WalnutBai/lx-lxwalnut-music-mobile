import { memo, type ReactNode } from 'react'
import { View } from 'react-native'

import Text from '@/components/common/Text'
import { useAk } from '@/screens/Home/Views/Setting/prts/useAk'

interface Props {
  label?: string
  value?: string
  active?: boolean
  right?: ReactNode
  full?: boolean
}

export default memo(
  ({ label, value, active = false, right, full = false }: Props) => {
    const { ak, s } = useAk()

    return (
      <View
        style={{
          width: full ? '100%' : undefined,
          position: 'relative',
          borderWidth: 1,
          borderColor: ak.border,
          backgroundColor: ak.tile,
          borderRadius: 0,
          paddingLeft: s(12),
          paddingRight: s(10),
          marginBottom: s(5),
        }}
      >
        <View
          pointerEvents="none"
          style={{
            position: 'absolute',
            left: 0,
            top: 0,
            bottom: 0,
            width: s(2),
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <View
            style={{
              width: s(2),
              height: s(18),
              backgroundColor: active ? ak.accent : ak.barIdle,
            }}
          />
        </View>
        {label ? (
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              gap: s(6),
              minHeight: s(40),
            }}
          >
            <Text
              size={13}
              color={active ? ak.fg : ak.fgSecondary}
              numberOfLines={1}
              style={{ flexShrink: 1, fontWeight: active ? '700' : '500' }}
            >
              {label}
            </Text>
            <View style={{ flexGrow: 1, flexShrink: 1, flexBasis: 0, minWidth: s(6) }} />
            {value ? (
              <Text
                size={11}
                color={active ? ak.accent : ak.fgMuted}
                numberOfLines={1}
                style={{ flexShrink: 0, fontFamily: 'monospace', fontWeight: '700' }}
              >
                {value}
              </Text>
            ) : null}
            {right}
          </View>
        ) : null}
      </View>
    )
  }
)
