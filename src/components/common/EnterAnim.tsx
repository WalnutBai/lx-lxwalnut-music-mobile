import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'

import { type StyleProp, type ViewStyle } from 'react-native'
import Animated, {
  cancelAnimation,
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withTiming,
} from 'react-native-reanimated'

type EnterAnimApi = {
  nextIndex: () => number
  epoch: number
}

const EnterAnimContext = createContext<EnterAnimApi | null>(null)

const STEP_MS = 60
const MAX_DELAY_MS = 300
const DURATION_MS = 320
const SCALE_FROM = 0.94

export const EnterAnimScope = ({ children, replay }: { children: ReactNode; replay?: boolean }) => {
  const counter = useRef(0)
  const nextIndex = useCallback(() => counter.current++, [])
  const [epoch, setEpoch] = useState(0)
  const prevReplay = useRef(replay)
  useLayoutEffect(() => {
    if (replay && !prevReplay.current) setEpoch((v) => v + 1)
    prevReplay.current = replay
  }, [replay])
  const api = useMemo<EnterAnimApi>(() => ({ nextIndex, epoch }), [nextIndex, epoch])
  return <EnterAnimContext.Provider value={api}>{children}</EnterAnimContext.Provider>
}

export const EnterAnimProvider = EnterAnimScope

export const useEnterAnimStyle = () => {
  const api = useContext(EnterAnimContext)
  const indexRef = useRef<number | null>(null)
  if (indexRef.current == null) indexRef.current = api ? api.nextIndex() : 0
  const index = indexRef.current
  const epoch = api ? api.epoch : 0
  const progress = useSharedValue(0)

  useLayoutEffect(() => {
    progress.value = 0
  }, [progress, epoch])

  useEffect(() => {
    const delay = Math.min(index * STEP_MS, MAX_DELAY_MS)
    progress.value = 0
    progress.value = withDelay(
      delay,
      withTiming(1, { duration: DURATION_MS, easing: Easing.out(Easing.cubic) })
    )
    return () => {
      cancelAnimation(progress)
    }
  }, [progress, index, epoch])

  return useAnimatedStyle(() => ({
    opacity: progress.value,
    transform: [{ scale: SCALE_FROM + (1 - SCALE_FROM) * progress.value }],
  }))
}

export const EnterBlock = ({
  children,
  style,
}: {
  children: ReactNode
  style?: StyleProp<ViewStyle>
}) => {
  const enterAnim = useEnterAnimStyle()
  return <Animated.View style={[enterAnim, style]}>{children}</Animated.View>
}

export const EnterAnimPage = ({
  active = true,
  children,
}: {
  active?: boolean
  children: ReactNode
}) => {
  const [epoch, setEpoch] = useState(0)
  const prevActiveRef = useRef(active)

  useEffect(() => {
    if (active && !prevActiveRef.current) setEpoch((v) => v + 1)
    prevActiveRef.current = active
  }, [active])

  return <EnterAnimScope key={`enter-${epoch}`}>{children}</EnterAnimScope>
}
