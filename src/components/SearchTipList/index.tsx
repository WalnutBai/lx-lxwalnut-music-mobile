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
import { useTheme } from '@/store/theme/hook'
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
  const theme = useTheme()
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
        <View style={{ ...styles.container, backgroundColor: theme['c-popup-background'] }}>
          <List ref={listRef} {...props} />
        </View>
        <View style={styles.blank} onTouchStart={onPressBg}></View>
      </Animated.View>
    ),
    [animStyle, onPressBg, props, theme]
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
  container: {
    flex: 0,
    maxHeight: '80%',
  },
  blank: {
    flex: 1,
    flexGrow: 1,
  },
})
