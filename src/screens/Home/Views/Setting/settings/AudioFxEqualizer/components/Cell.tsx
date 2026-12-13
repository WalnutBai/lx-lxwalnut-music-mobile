import { memo, useEffect, type ReactNode } from 'react'
import { Pressable, StyleSheet, View } from 'react-native'
import Animated, {
  ReduceMotion,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated'
import Text from '@/components/common/Text'
import { useAk } from '../../../prts/useAk'

export const HEAD_H = 30
export const CHIP_H = 34
export const BOARD_PAD = 10

const BOX = 15
const LINE = 9
const THICK = 1.5

const FoldMark = memo(({ open }: { open: boolean }) => {
  const { ak, s } = useAk()
  const vertical = useSharedValue(open ? 0 : 1)

  useEffect(() => {
    vertical.value = withTiming(open ? 0 : 1, {
      duration: 150,
      reduceMotion: ReduceMotion.System,
    })
  }, [open, vertical])

  const verticalStyle = useAnimatedStyle(() => ({ transform: [{ scaleY: vertical.value }] }))

  const box = s(BOX)
  const line = s(LINE)
  const thick = s(THICK)
  const color = open ? ak.accentFg : ak.fgMuted

  return (
    <View
      style={{
        width: box,
        height: box,
        borderWidth: StyleSheet.hairlineWidth,
        borderColor: open ? ak.accent : ak.border,
        backgroundColor: open ? ak.accent : 'transparent',
      }}
    >
      <View
        style={{
          position: 'absolute',
          left: (box - line) / 2,
          top: (box - thick) / 2,
          width: line,
          height: thick,
          backgroundColor: color,
        }}
      />
      <Animated.View
        style={[
          {
            position: 'absolute',
            left: (box - thick) / 2,
            top: (box - line) / 2,
            width: thick,
            height: line,
            backgroundColor: color,
          },
          verticalStyle,
        ]}
      />
    </View>
  )
})

export interface CellProps {
  index: string
  name: string
  en?: string
  meta?: string
  active?: boolean
  open?: boolean
  last?: boolean
  right?: boolean
  full?: boolean
  onToggle: () => void
  children?: ReactNode
}

export default memo(
  ({
    index,
    name,
    en,
    meta,
    active = false,
    open = false,
    last,
    right,
    full,
    onToggle,
    children,
  }: CellProps) => {
    const { ak, s } = useAk()

    return (
      <View
        style={{
          flexGrow: full ? 0 : 1,
          flexShrink: 1,
          flexBasis: full ? 'auto' : 0,
          borderRightWidth: right || full ? 0 : StyleSheet.hairlineWidth,
          borderRightColor: ak.borderSubtle,
          borderBottomWidth: last ? 0 : StyleSheet.hairlineWidth,
          borderBottomColor: ak.borderSubtle,
          backgroundColor: open ? ak.surface2 : 'transparent',
        }}
      >
        {open ? (
          <View
            pointerEvents="none"
            style={{
              position: 'absolute',
              left: 0,
              top: 0,
              width: 0,
              height: 0,
              borderStyle: 'solid',
              borderTopWidth: s(9),
              borderRightWidth: s(9),
              borderTopColor: ak.accent,
              borderRightColor: 'transparent',
              zIndex: 2,
            }}
          />
        ) : null}

        <Pressable
          onPress={onToggle}
          accessibilityRole="button"
          accessibilityState={{ expanded: open }}
          accessibilityLabel={name}
          style={{
            height: s(HEAD_H),
            flexDirection: 'row',
            alignItems: 'center',
            gap: s(7),
            paddingRight: s(BOARD_PAD),
          }}
        >
          <View
            style={{
              width: s(2),
              height: s(16),
              backgroundColor: active ? ak.accent : ak.switchOff,
            }}
          />
          <Text
            size={9}
            color={ak.fgSubtle}
            numberOfLines={1}
            style={{
              width: s(14),
              fontFamily: 'monospace',
              fontWeight: '700',
              letterSpacing: s(9) * 0.08,
            }}
          >
            {index}
          </Text>
          <Text
            size={14}
            color={ak.fg}
            numberOfLines={1}
            style={{ fontWeight: '700', flexShrink: 1 }}
          >
            {name}
          </Text>
          {en ? (
            <Text
              size={8}
              color={ak.fgSubtle}
              numberOfLines={1}
              style={{
                fontFamily: 'monospace',
                fontWeight: '700',
                letterSpacing: s(8) * 0.16,
                textTransform: 'uppercase',
                flexShrink: 1,
              }}
            >
              {en}
            </Text>
          ) : null}
          <View style={{ flexGrow: 1, flexShrink: 1, flexBasis: 0 }} />
          {meta ? (
            <Text
              size={10}
              color={ak.fgSubtle}
              numberOfLines={1}
              style={{ fontFamily: 'monospace', fontWeight: '700', letterSpacing: s(10) * 0.08 }}
            >
              {meta}
            </Text>
          ) : null}
          <FoldMark open={open} />
        </Pressable>

        {children}
      </View>
    )
  }
)
