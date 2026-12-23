import {
  useRef,
  useState,
  useCallback,
  useMemo,
  forwardRef,
  useImperativeHandle,
  memo,
  type Ref,
} from 'react'
import { StyleSheet, View } from 'react-native'
import { BlurView } from '@react-native-community/blur'
import Animated, {
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated'
import { useTheme } from '@/store/theme/hook'
import { useSettingValue } from '@/store/setting/hook'
import { parseColor, toCssRgba } from '@/utils/color'
import List, { type ItemT, type ListProps, type ListType } from './List'

export interface SearchTipListProps<T> extends ListProps<T> {
  onPressBg?: () => void
}
export interface SearchTipListType<T> {
  setList: (list: T[]) => void
  setHeight: (height: number) => void
}

const noop = () => {}

const Component = <T extends ItemT<T>>(
  { onPressBg = noop, ...props }: SearchTipListProps<T>,
  ref: Ref<SearchTipListType<T>>
) => {
  const translateY = useSharedValue(0)
  const scaleY = useSharedValue(0)
  const [visible, setVisible] = useState(false)
  const [animatePlayed, setAnimatPlayed] = useState(true)
  const listRef = useRef<ListType<T>>(null)
  const prevListRef = useRef<T[]>([])
  const heightRef = useRef(0)

  useImperativeHandle(ref, () => ({
    setList(list) {
      if (prevListRef.current.length) {
        if (!list.length) handleHide()
      } else if (list.length) handleShow()
      prevListRef.current = list
      requestAnimationFrame(() => {
        listRef.current?.setList(list)
      })
    },
    setHeight(height) {
      heightRef.current = height
    },
  }))

  const finishShow = useCallback(() => {
    setAnimatPlayed(true)
  }, [])

  const finishHide = useCallback(() => {
    setVisible(false)
    setAnimatPlayed(true)
  }, [])

  const handleShow = useCallback(() => {
    if (!heightRef.current) return
    setVisible(true)
    setAnimatPlayed(false)
    requestAnimationFrame(() => {
      translateY.value = -heightRef.current / 2
      scaleY.value = 0
      translateY.value = withTiming(0, { duration: 300 }, (finished) => {
        if (finished) runOnJS(finishShow)()
      })
      scaleY.value = withTiming(1, { duration: 300 })
    })
  }, [translateY, scaleY, finishShow])

  const handleHide = useCallback(() => {
    setAnimatPlayed(false)
    translateY.value = withTiming(-heightRef.current / 2, { duration: 300 })
    scaleY.value = withTiming(0, { duration: 300 }, (finished) => {
      if (finished) runOnJS(finishHide)()
    })
  }, [translateY, scaleY, finishHide])

  const animStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: translateY.value }, { scaleY: scaleY.value }],
  }))

  const component = useMemo(
    () => (
      <Animated.View style={[styles.anima, animStyle]}>
        <View style={styles.glassContainer}>
          {/* 2026-12-03: frosted-glass dropdown. The blur layer (Dimezis BlurView v2
              samples the window content directly, RenderEffect on API 31+) blurs the
              search page behind the popup; a tint layer built from the popup theme
              color at the configured opacity keeps text readable. opacity=100 skips
              the blur entirely and falls back to the original solid popup background. */}
          <FrostedSurface>
            <List ref={listRef} {...props} />
          </FrostedSurface>
        </View>
        <View style={styles.blank} onTouchStart={onPressBg}></View>
      </Animated.View>
    ),
    [animStyle, onPressBg, props]
  )

  return !visible && animatePlayed ? null : component
}

export default forwardRef(Component) as <T>(
  p: SearchTipListProps<T> & { ref?: Ref<SearchTipListType<T>> }
) => JSX.Element | null

const BLUR_AMOUNT = 10

/**
 * Blur + theme-tinted overlay behind the suggestion list. Renders children on top of
 * the frosted surface; when the configured tint opacity is 100% the blur layer is
 * skipped and the surface is fully opaque.
 */
const FrostedSurface = memo(({ children }: { children: React.ReactNode }) => {
  const theme = useTheme()
  const opacitySetting = useSettingValue('theme.searchTipOpacity')
  const tintAlpha = Math.min(1, Math.max(0, (opacitySetting ?? 50) / 100))
  const solid = tintAlpha >= 1
  const tint = toCssRgba(parseColor(theme['c-popup-background'] as string), tintAlpha)
  return (
    <View style={[styles.container, styles.glassClip]}>
      {!solid && (
        <BlurView
          style={StyleSheet.absoluteFill}
          blurType={theme.isDark ? 'dark' : 'light'}
          blurAmount={BLUR_AMOUNT}
          overlayColor="transparent"
        />
      )}
      <View style={[StyleSheet.absoluteFill, { backgroundColor: tint }]} pointerEvents="none" />
      {children}
    </View>
  )
})

const styles = StyleSheet.create({
  anima: {
    position: 'absolute',
    left: 0,
    top: 0,
    height: '100%',
    width: '100%',
    zIndex: 10,
  },
  glassContainer: {
    flex: 0,
    maxHeight: '80%',
  },
  container: {
    flex: 0,
  },
  glassClip: {
    overflow: 'hidden',
  },
  blank: {
    flex: 1,
    flexGrow: 1,
  },
})
