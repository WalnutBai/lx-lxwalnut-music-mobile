import { memo, type ReactNode, useEffect } from 'react'
import { Pressable, StyleSheet, View } from 'react-native'
import Animated, { Easing, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated'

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

const FoldMark = memo(({ expanded, color, accent, accentFg }: { expanded: boolean; color: string; accent: string; accentFg: string }) => {
  const { s } = useAk()
  const v = useSharedValue(expanded ? 0 : 1)

  useEffect(() => {
    v.value = withTiming(expanded ? 0 : 1, { duration: 150 })
  }, [expanded, v])

  const vertical = useAnimatedStyle(() => ({ transform: [{ scaleY: v.value }] }))

  const line = expanded ? accentFg : color

  return (
    <View
      style={{
        width: s(18),
        height: s(18),
        alignItems: 'center',
        justifyContent: 'center',
        borderWidth: StyleSheet.hairlineWidth,
        borderColor: expanded ? accent : color,
        backgroundColor: expanded ? accent : 'transparent',
      }}
    >
      <View style={{ position: 'absolute', width: s(9), height: s(1.5), backgroundColor: line }} />
      <Animated.View
        style={[{ position: 'absolute', width: s(1.5), height: s(9), backgroundColor: line }, vertical]}
      />
    </View>
  )
})

export default memo(
  ({ label, labelEn, count, total, expanded, onToggle, children, value, last = false }: Props) => {
    const { ak, s } = useAk()
    const progress = useSharedValue(expanded ? 1 : 0)
    const contentH = useSharedValue(0)

    useEffect(() => {
      progress.value = withTiming(expanded ? 1 : 0, {
        duration: expanded ? 260 : 240,
        easing: Easing.out(Easing.cubic),
      })
    }, [expanded, progress])

    const bodyStyle = useAnimatedStyle(() => ({
      height: progress.value * Math.max(0, contentH.value),
      overflow: 'hidden',
    }))

    return (
      <View style={{ borderBottomWidth: last ? 0 : StyleSheet.hairlineWidth, borderBottomColor: ak.borderSubtle }}>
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
          <View
            style={{
              width: s(2),
              height: s(15),
              marginRight: s(8),
              backgroundColor: expanded ? ak.accent : ak.borderStrong,
            }}
          />
          <View style={{ flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'baseline' }}>
            <Text size={14} color={ak.fg} numberOfLines={1} style={{ fontWeight: '700', flexShrink: 1 }}>
              {label}
            </Text>
            {labelEn ? (
              <Text
                size={8.5}
                color={ak.fgSubtle}
                numberOfLines={1}
                style={{
                  marginLeft: s(6),
                  fontFamily: 'monospace',
                  fontWeight: '700',
                  letterSpacing: s(8.5) * 0.12,
                  flexShrink: 0,
                }}
              >
                {labelEn}
              </Text>
            ) : null}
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

        <Animated.View style={bodyStyle}>
          <View
            collapsable={false}
            style={{ position: 'absolute', left: 0, right: 0, top: 0 }}
            onLayout={(e) => {
              const h = e.nativeEvent.layout.height
              if (h > 0 && Math.abs(h - contentH.value) > 1) contentH.value = h
            }}
          >
            <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
              {children}
            </View>
          </View>
        </Animated.View>
      </View>
    )
  }
)
