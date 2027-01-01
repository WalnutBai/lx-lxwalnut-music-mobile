import {
  useRef,
  useState,
  useCallback,
  useMemo,
  forwardRef,
  useImperativeHandle,
  type Ref,
} from 'react'
import { StyleSheet, View } from 'react-native'
import Animated, {
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated'
import { BlurView } from '@react-native-community/blur'
import { useSurface, useTheme } from '@/store/theme/hook'
import { useSettingValue } from '@/store/setting/hook'
import { parseColor, toCssRgba } from '@/utils/color'
import List, { type ItemT, type ListProps, type ListType } from './List'

export interface SearchTipListProps<T> extends ListProps<T> {
  onPressBg?: () => void
  onHidden?: () => void
  inset?: number
  itemHeight?: number
  maxVisible?: number
}
export interface SearchTipListType<T> {
  setList: (list: T[]) => void
  setHeight: (height: number) => void
}

const noop = () => {}
const BLUR_AMOUNT = 10
const PANEL_PADDING = 4
const PANEL_RADIUS = 20
const DEFAULT_ITEM_HEIGHT = 44
const DEFAULT_MAX_VISIBLE = 8

const Component = <T extends ItemT<T>>(
  {
    onPressBg = noop,
    onHidden,
    inset = 0,
    itemHeight = DEFAULT_ITEM_HEIGHT,
    maxVisible = DEFAULT_MAX_VISIBLE,
    ...props
  }: SearchTipListProps<T>,
  ref: Ref<SearchTipListType<T>>
) => {
  const surface = useSurface()
  const theme = useTheme()
  const opacitySetting = useSettingValue('theme.searchTipOpacity')
  const translateY = useSharedValue(0)
  const scaleY = useSharedValue(0)
  const [visible, setVisible] = useState(false)
  const [animatePlayed, setAnimatPlayed] = useState(true)
  const [panelHeight, setPanelHeight] = useState(0)
  const listRef = useRef<ListType<T>>(null)
  const prevListRef = useRef<T[]>([])
  const heightRef = useRef(0)
  const explicitHeightRef = useRef(0)

  useImperativeHandle(ref, () => ({
    setList(list) {
      if (list.length) {
        const nextHeight =
          explicitHeightRef.current ||
          Math.min(list.length, maxVisible) * itemHeight + PANEL_PADDING * 2
        if (nextHeight !== heightRef.current) {
          heightRef.current = nextHeight
          setPanelHeight(nextHeight)
        }
      }
      if (prevListRef.current.length) {
        if (!list.length) handleHide()
      } else if (list.length) handleShow()
      else if (!list.length) onHidden?.()
      prevListRef.current = list
      requestAnimationFrame(() => {
        listRef.current?.setList(list)
      })
    },
    setHeight(height) {
      explicitHeightRef.current = height
    },
  }))

  const finishShow = useCallback(() => {
    setAnimatPlayed(true)
  }, [])

  const finishHide = useCallback(() => {
    setVisible(false)
    setAnimatPlayed(true)
    onHidden?.()
  }, [onHidden])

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

  const tintAlpha = Math.min(1, Math.max(0, (opacitySetting ?? 50) / 100))
  const tint = toCssRgba(parseColor(theme['c-popup-background'] as string), tintAlpha)

  const component = useMemo(
    () => (
      <Animated.View style={[styles.anima, animStyle]}>
        <View
          style={[
            styles.panel,
            {
              height: panelHeight,
              marginHorizontal: inset,
              borderColor: surface.border,
            },
          ]}
        >
          {tintAlpha < 1 && (
            <BlurView
              style={StyleSheet.absoluteFill}
              blurType={theme.isDark ? 'dark' : 'light'}
              blurAmount={BLUR_AMOUNT}
              overlayColor="transparent"
            />
          )}
          <View
            style={[StyleSheet.absoluteFill, { backgroundColor: tint }]}
            pointerEvents="none"
          />
          <List ref={listRef} {...props} />
        </View>
        <View style={styles.blank} onTouchStart={onPressBg}></View>
      </Animated.View>
    ),
    [animStyle, inset, onPressBg, panelHeight, props, surface.border, tint, tintAlpha]
  )

  return !visible && animatePlayed ? null : component
}

export default forwardRef(Component) as <T>(
  p: SearchTipListProps<T> & { ref?: Ref<SearchTipListType<T>> }
) => JSX.Element | null

const styles = StyleSheet.create({
  anima: {
    position: 'absolute',
    left: 0,
    top: 0,
    height: '100%',
    width: '100%',
    zIndex: 10,
  },
  panel: {
    flex: 0,
    borderRadius: PANEL_RADIUS,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
    paddingVertical: PANEL_PADDING,
  },
  blank: {
    flex: 1,
    flexGrow: 1,
  },
})
