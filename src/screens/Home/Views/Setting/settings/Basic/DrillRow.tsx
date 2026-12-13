import { memo } from 'react'
import { Pressable, StyleSheet, View } from 'react-native'

import Text from '@/components/common/Text'
import { useAk } from '../../prts/useAk'

interface Props {
  label: string
  labelEn?: string
  count: number
  total: number
  expanded: boolean
  onToggle: () => void
  last?: boolean
}

export default memo(({ label, labelEn, count, total, expanded, onToggle, last = false }: Props) => {
  const { ak, s } = useAk()

  return (
    <Pressable
      onPress={onToggle}
      accessibilityRole="button"
      accessibilityState={{ expanded }}
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        minHeight: s(44),
        paddingLeft: s(14),
        paddingRight: s(12),
        borderBottomWidth: last ? 0 : StyleSheet.hairlineWidth,
        borderBottomColor: ak.borderSubtle,
      }}
    >
      <View style={{ flex: 1, minWidth: 0 }}>
        <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: s(8) }}>
          <Text size={14} color={ak.fg} numberOfLines={1} style={{ fontWeight: '700' }}>
            {label}
          </Text>
          {labelEn ? (
            <Text size={8.5} color={ak.fgSubtle} numberOfLines={1} style={{ fontFamily: 'monospace' }}>
              {labelEn}
            </Text>
          ) : null}
        </View>
      </View>
      <Text size={10} color={ak.fgMuted} style={{ fontFamily: 'monospace', marginRight: s(8) }}>
        {`${count}/${total}`}
      </Text>
      <Text size={12} color={ak.fgMuted} style={{ transform: [{ rotate: expanded ? '90deg' : '0deg' }] }}>
        ›
      </Text>
    </Pressable>
  )
})
