import { memo, type ReactNode } from 'react'
import { Pressable, StyleSheet, View } from 'react-native'

import Text from '@/components/common/Text'
import { useAk } from '../prts/useAk'

interface Props {
  label: string
  labelEn?: string
  desc?: string
  right?: ReactNode
  disabled?: boolean
  last?: boolean
  onPress?: () => void
}

export default memo(
  ({ label, labelEn, desc, right, disabled = false, last = false, onPress }: Props) => {
    const { ak, s } = useAk()

    const content = (
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          minHeight: s(44),
          paddingLeft: s(14),
          paddingRight: s(12),
          paddingVertical: s(6),
          borderBottomWidth: last ? 0 : StyleSheet.hairlineWidth,
          borderBottomColor: ak.borderSubtle,
          opacity: disabled ? 0.55 : 1,
        }}
      >
        <View style={{ flex: 1, minWidth: 0 }}>
          <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: s(8) }}>
            <Text size={14} color={ak.fg} numberOfLines={1} style={{ fontWeight: '600' }}>
              {label}
            </Text>
            {labelEn ? (
              <Text size={8.5} color={ak.fgSubtle} numberOfLines={1} style={{ fontFamily: 'monospace' }}>
                {labelEn}
              </Text>
            ) : null}
          </View>
          {desc ? (
            <Text size={11} color={ak.fgMuted} numberOfLines={1} style={{ marginTop: s(2) }}>
              {desc}
            </Text>
          ) : null}
        </View>
        {right}
      </View>
    )

    if (!onPress) return content
    return (
      <Pressable onPress={disabled ? undefined : onPress} accessibilityRole="button">
        {content}
      </Pressable>
    )
  }
)
