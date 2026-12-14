import { memo, useEffect, useRef, useState, type ReactNode } from 'react'
import { BackHandler, Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native'
import Animated, {
  Easing,
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated'

import { Icon } from '@/components/common/Icon'
import PanelHandle from '@/components/common/PanelHandle'
import Text from '@/components/common/Text'
import { useWindowSize } from '@/utils/hooks'
import { useStatsTokens } from './tokens'

interface Props {
  visible: boolean
  title: string
  subtitle?: string
  onClose: () => void
  children: ReactNode
  maxHeightRatio?: number
}

const BottomSheet = memo(
  ({ visible, title, subtitle, onClose, children, maxHeightRatio = 0.78 }: Props) => {
    const { s, c, bottomInset } = useStatsTokens()
    const { height: windowHeight } = useWindowSize()
    const progress = useSharedValue(0)
    const [mounted, setMounted] = useState(visible)
    const openRef = useRef(visible)

    useEffect(() => {
      if (visible) {
        if (!openRef.current) {
          openRef.current = true
          setMounted(true)
        }
        progress.value = withTiming(1, {
          duration: 240,
          easing: Easing.out(Easing.cubic),
        })
        return
      }
      if (!openRef.current) return
      openRef.current = false
      progress.value = withTiming(
        0,
        { duration: 180, easing: Easing.in(Easing.cubic) },
        (finished) => {
          if (finished) runOnJS(setMounted)(false)
        }
      )
    }, [visible, progress])

    useEffect(() => {
      if (!visible) return
      const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
        onClose()
        return true
      })
      return () => subscription.remove()
    }, [visible, onClose])

    const sheetStyle = useAnimatedStyle(() => ({
      transform: [{ translateY: (1 - progress.value) * windowHeight * maxHeightRatio }],
    }))
    const backdropStyle = useAnimatedStyle(() => ({ opacity: progress.value * 0.55 }))

    if (!mounted) return null

    return (
      <Modal
        visible
        transparent
        animationType="none"
        statusBarTranslucent
        onRequestClose={onClose}
      >
        <View style={{ flex: 1 }}>
          <Animated.View
            style={[StyleSheet.absoluteFill, { backgroundColor: c.scrim }, backdropStyle]}
          />
          <Pressable style={StyleSheet.absoluteFill} onPress={onClose} />
          <Animated.View
            style={[
              {
                position: 'absolute',
                left: 0,
                right: 0,
                bottom: 0,
                maxHeight: windowHeight * maxHeightRatio,
                backgroundColor: c.sheet,
                borderTopLeftRadius: s(14),
                borderTopRightRadius: s(14),
                borderTopWidth: StyleSheet.hairlineWidth,
                borderTopColor: c.accentMuted,
                overflow: 'hidden',
                paddingBottom: Math.max(bottomInset, s(16)),
              },
              sheetStyle,
            ]}
          >
            <PanelHandle onDragClose={onClose} marginTop={s(6)} marginBottom={0} />
            <View
              style={{
                height: s(44),
                flexDirection: 'row',
                alignItems: 'center',
                paddingHorizontal: s(12),
              }}
            >
              <View style={{ width: s(40) }} />
              <Text
                size={16}
                color={c.fg}
                numberOfLines={1}
                style={{ flex: 1, textAlign: 'center', fontWeight: '700' }}
              >
                {title}
              </Text>
              <Pressable
                accessibilityRole="button"
                onPress={onClose}
                style={({ pressed }) => ({
                  width: s(40),
                  height: s(40),
                  alignItems: 'center',
                  justifyContent: 'center',
                  borderRadius: s(10),
                  backgroundColor: pressed ? c.press : 'transparent',
                })}
              >
                <Icon name="close" rawSize={s(18)} color={c.fg3} />
              </Pressable>
            </View>
            {subtitle ? (
              <Text
                size={11.5}
                color={c.fg3}
                numberOfLines={1}
                style={{ textAlign: 'center', paddingBottom: s(10) }}
              >
                {subtitle}
              </Text>
            ) : null}
            <ScrollView
              style={{ flexGrow: 0, flexShrink: 1 }}
              contentContainerStyle={{ paddingHorizontal: s(14), paddingBottom: s(8) }}
            >
              {children}
            </ScrollView>
          </Animated.View>
        </View>
      </Modal>
    )
  }
)

export default BottomSheet
