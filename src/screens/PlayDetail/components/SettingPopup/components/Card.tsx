import { memo, type ReactNode } from 'react'
import { StyleSheet, View } from 'react-native'

import Text from '@/components/common/Text'
import { safeChildren } from '@/utils/safeChildren'
import { useAk } from '@/screens/Home/Views/Setting/prts/useAk'

interface Props {
  label?: string
  en?: string
  active?: boolean
  children?: ReactNode
}

export default memo(({ label, en, active = false, children }: Props) => {
  const { ak, s } = useAk()

  return (
    <View
      style={{
        borderWidth: StyleSheet.hairlineWidth,
        borderColor: ak.border,
        borderLeftWidth: s(2),
        borderLeftColor: active ? ak.accent : ak.borderStrong,
        backgroundColor: ak.tile,
        borderRadius: 0,
        paddingHorizontal: s(12),
        paddingTop: s(8),
        paddingBottom: s(10),
      }}
    >
      {label ? (
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'baseline',
            gap: s(7),
            marginBottom: s(8),
          }}
        >
          <Text
            size={13}
            color={ak.fg}
            numberOfLines={2}
            style={{ flexGrow: 1, flexShrink: 1, flexBasis: 0, fontWeight: '500' }}
          >
            {label}
          </Text>
          {en ? (
            <Text
              size={8}
              color={ak.fgSubtle}
              numberOfLines={1}
              style={{
                flexShrink: 0,
                fontFamily: 'monospace',
                fontWeight: '700',
                letterSpacing: s(8) * 0.14,
                textTransform: 'uppercase',
              }}
            >
              {en}
            </Text>
          ) : null}
        </View>
      ) : null}
      {safeChildren(children)}
    </View>
  )
})
