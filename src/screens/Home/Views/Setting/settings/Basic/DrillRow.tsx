import { memo, type ReactNode } from 'react'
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
  children?: ReactNode | ReactNode[]
  value?: string
  last?: boolean
}

const FoldMark = memo(
  ({
    expanded,
    color,
    accent,
    accentFg,
  }: {
    expanded: boolean
    color: string
    accent: string
    accentFg: string
  }) => {
    const { s } = useAk()
    const line = expanded ? accentFg : color

    return (
      <View
        style={{
          width: s(18),
          height: s(18),
          borderRadius: s(18) / 2,
          alignItems: 'center',
          justifyContent: 'center',
          borderWidth: StyleSheet.hairlineWidth,
          borderColor: expanded ? accent : color,
          backgroundColor: expanded ? accent : 'transparent',
        }}
      >
        <View style={{ position: 'absolute', width: s(9), height: s(1.5), backgroundColor: line }} />
        {expanded ? null : (
          <View
            style={{ position: 'absolute', width: s(1.5), height: s(9), backgroundColor: line }}
          />
        )}
      </View>
    )
  }
)

export default memo(
  ({ label, count, total, expanded, onToggle, children, value, last = false }: Props) => {
    const { ak, s } = useAk()

    return (
      <View>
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
          }}
        >
          <View style={{ flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'baseline' }}>
            <Text
              size={14}
              color={ak.fg}
              numberOfLines={1}
              style={{ fontWeight: '700', flexShrink: 1 }}
            >
              {label}
            </Text>
          </View>
          {value ? (
            <Text
              size={11}
              color={ak.fgMuted}
              numberOfLines={1}
              style={{ fontFamily: 'monospace', fontWeight: '700', marginRight: s(8) }}
            >
              {value}
            </Text>
          ) : null}
          <Text
            size={10}
            color={ak.fgMuted}
            style={{ fontFamily: 'monospace', marginRight: s(8) }}
          >
            {`${count}/${total}`}
          </Text>
          <FoldMark expanded={expanded} color={ak.fgMuted} accent={ak.accent} accentFg={ak.accentFg} />
        </Pressable>

        {expanded ? (
          <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>{children}</View>
        ) : null}
      </View>
    )
  }
)
