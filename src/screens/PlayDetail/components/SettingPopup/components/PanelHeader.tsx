import { memo, type ReactNode } from 'react'
import { Pressable, StyleSheet, View } from 'react-native'
import Text from '@/components/common/Text'
import { useAk } from '@/screens/Home/Views/Setting/prts/useAk'

interface Props {
  title: string
  subtitle?: string
  meta?: string
  expanded?: boolean
  onToggle?: () => void
  onClose?: () => void
  right?: ReactNode
}

export default memo(({ title, subtitle, meta, expanded, onToggle, onClose, right }: Props) => {
  const { ak, s } = useAk()

  const head = (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        height: s(56),
        paddingLeft: s(14),
        paddingRight: s(14),
        gap: s(10),
        borderBottomWidth: StyleSheet.hairlineWidth,
        borderBottomColor: ak.borderSubtle,
      }}
    >
      <View style={{ width: s(2), height: s(24), backgroundColor: ak.accent }} />
      <View style={{ flexGrow: 1, flexShrink: 1, flexBasis: 0 }}>
        <Text size={15} color={ak.fg} numberOfLines={1} style={{ fontWeight: '600' }}>
          {title}
        </Text>
        {subtitle ? (
          <Text
            size={8.5}
            color={ak.fgSubtle}
            numberOfLines={1}
            style={{
              marginTop: s(3),
              fontFamily: 'monospace',
              fontWeight: '700',
              letterSpacing: s(8.5) * 0.16,
              textTransform: 'uppercase',
            }}
          >
            {subtitle}
          </Text>
        ) : null}
      </View>
      {right}
      {meta ? (
        <Text
          size={10}
          color={ak.fgSubtle}
          numberOfLines={1}
          style={{ fontFamily: 'monospace', fontWeight: '700', letterSpacing: s(10) * 0.1 }}
        >
          {meta}
        </Text>
      ) : null}
      {onToggle || onClose ? (
        <Pressable
          onPress={onToggle ?? onClose}
          hitSlop={s(8)}
          accessibilityRole="button"
          accessibilityState={onToggle ? { expanded } : undefined}
          style={{
            width: s(24),
            height: s(24),
            alignItems: 'center',
            justifyContent: 'center',
            backgroundColor: onClose && !onToggle ? ak.accent : ak.accent,
          }}
        >
          <Text size={13} color={ak.accentFg} style={{ fontWeight: '700' }}>
            {onClose && !onToggle ? '✕' : expanded ? '−' : '+'}
          </Text>
        </Pressable>
      ) : null}
    </View>
  )

  return onToggle ? (
    <Pressable onPress={onToggle} accessibilityRole="button" accessibilityState={{ expanded }}>
      {head}
    </Pressable>
  ) : (
    head
  )
})
