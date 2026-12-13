import { memo, useEffect, useState, type ReactNode } from 'react'
import { Pressable, StyleSheet, View } from 'react-native'
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated'
import Text from '@/components/common/Text'
import { useAk } from './useAk'
import { AK_DUR, AK_SHAPE } from './tokens'

interface Props {
  title: string
  titleEn?: string
  index?: string
  count?: number | string
  right?: ReactNode
  children: ReactNode | ReactNode[]
  collapsible?: boolean
  defaultExpanded?: boolean
  sectionId?: string
}

const HEAD_H = AK_SHAPE.headerH
const FOLD = AK_SHAPE.foldSize
const BAR_W = AK_SHAPE.barLg

const AkPanel = ({
  title,
  titleEn,
  index,
  count,
  right,
  children,
  collapsible = false,
  defaultExpanded = true,
}: Props) => {
  const { ak, s } = useAk()
  const [expanded, setExpanded] = useState(collapsible ? defaultExpanded : true)
  const open = collapsible ? expanded : true

  const progress = useSharedValue(open ? 1 : 0)
  const contentH = useSharedValue(0)

  useEffect(() => {
    progress.value = withTiming(open ? 1 : 0, {
      duration: open ? AK_DUR.slow : AK_DUR.normal,
      easing: Easing.out(Easing.cubic),
    })
  }, [open, progress])

  const foldV = useSharedValue(open ? 0 : 1)

  useEffect(() => {
    foldV.value = withTiming(open ? 0 : 1, { duration: AK_DUR.fast })
  }, [open, foldV])

  const bodyStyle = useAnimatedStyle(() => ({
    height: progress.value * Math.max(0, contentH.value),
    overflow: 'hidden',
  }))

  const foldVStyle = useAnimatedStyle(() => ({ transform: [{ scaleY: foldV.value }] }))

  const toggle = () => {
    if (!collapsible) return
    setExpanded((prev) => !prev)
  }

  const header = (
    <>
      <View
        style={{
          width: s(BAR_W),
          height: s(24),
          backgroundColor: ak.accent,
        }}
      />
      {index ? (
        <Text
          size={11}
          color={ak.fgSubtle}
          style={{
            fontFamily: 'monospace',
            fontWeight: '700',
            letterSpacing: s(11) * 0.12,
          }}
        >
          {index}
        </Text>
      ) : null}
      <View style={{ flexGrow: 1, flexShrink: 1, flexBasis: 0, minWidth: 0 }}>
        <Text
          size={17}
          color={ak.fg}
          numberOfLines={1}
          style={{ fontWeight: '800', letterSpacing: s(17) * 0.01 }}
        >
          {title}
        </Text>
        {titleEn ? (
          <Text
            size={9}
            color={ak.fgSubtle}
            numberOfLines={1}
            style={{
              marginTop: s(3),
              fontFamily: 'monospace',
              fontWeight: '700',
              letterSpacing: s(9) * 0.16,
              textTransform: 'uppercase',
            }}
          >
            {titleEn}
          </Text>
        ) : null}
      </View>
      {right ? <View>{right}</View> : null}
      {count != null ? (
        <Text
          size={10}
          color={ak.fgSubtle}
          style={{
            fontFamily: 'monospace',
            fontWeight: '700',
            letterSpacing: s(10) * 0.08,
          }}
        >
          {typeof count === 'number' ? String(count).padStart(2, '0') : count}
        </Text>
      ) : null}
      {collapsible ? (
        <View
          style={{
            width: s(FOLD),
            height: s(FOLD),
            borderWidth: StyleSheet.hairlineWidth,
            borderColor: open ? ak.accent : ak.border,
            backgroundColor: open ? ak.accent : 'transparent',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <View
            style={{
              position: 'absolute',
              width: s(9),
              height: s(1.5),
              backgroundColor: open ? ak.accentFg : ak.fgMuted,
            }}
          />
          <Animated.View
            style={[
              {
                position: 'absolute',
                width: s(1.5),
                height: s(9),
                backgroundColor: open ? ak.accentFg : ak.fgMuted,
              },
              foldVStyle,
            ]}
          />
        </View>
      ) : null}
    </>
  )

  const headerStyle = {
    height: s(HEAD_H),
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    paddingLeft: s(14),
    paddingRight: s(14),
    gap: s(12),
  }

  return (
    <View
      style={{
        borderWidth: StyleSheet.hairlineWidth,
        borderColor: ak.border,
        borderLeftWidth: s(BAR_W),
        borderLeftColor: ak.accent,
        backgroundColor: ak.tile,
        overflow: 'hidden',
      }}
    >
      {collapsible ? (
        <Pressable
          onPress={toggle}
          accessibilityRole="button"
          accessibilityLabel={title}
          accessibilityState={{ expanded: open }}
          style={headerStyle}
        >
          {header}
        </Pressable>
      ) : (
        <View style={headerStyle}>{header}</View>
      )}
      <Animated.View style={bodyStyle}>
        <View
          collapsable={false}
          style={{ position: 'absolute', left: 0, right: 0, top: 0 }}
          onLayout={(e) => {
            const h = e.nativeEvent.layout.height
            if (h > 0 && Math.abs(h - contentH.value) > 1) contentH.value = h
          }}
        >
          {children}
        </View>
      </Animated.View>
    </View>
  )
}

export default memo(AkPanel)
export { AkPanel }
