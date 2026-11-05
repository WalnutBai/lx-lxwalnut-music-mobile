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

import { Animated, Easing, type StyleProp, type ViewStyle } from 'react-native'

type EnterAnimApi = {
  /** Allocates the next stagger index; stays fixed for the lifetime of one mount. */
  nextIndex: () => number
  /** Incremented to replay the entrance in place, without remounting the blocks. */
  epoch: number
}

const EnterAnimContext = createContext<EnterAnimApi | null>(null)

const STEP_MS = 60
const MAX_DELAY_MS = 300
const DURATION_MS = 320
const SCALE_FROM = 0.94

/** 给一组块分配入场序号（不包它时，所有块同时播放） */
export const EnterAnimScope = ({
  children,
  replay,
}: {
  children: ReactNode
  /**
   * Flip false -> true to replay every block's entrance **in place**. `EnterAnimPage`
   * replays by remounting the scope; on a page that stays mounted inside the pager
   * that recreates the whole subtree during the switch frame, which is the costly path.
   */
  replay?: boolean
}) => {
  const counter = useRef(0)
  const nextIndex = useCallback(() => counter.current++, [])
  const [epoch, setEpoch] = useState(0)
  const prevReplay = useRef(replay)
  // Layout effect, not effect: the epoch bump must land in the same commit as the page
  // becoming active, otherwise one frame paints at the finished state before the restart.
  useLayoutEffect(() => {
    if (replay && !prevReplay.current) setEpoch((v) => v + 1)
    prevReplay.current = replay
  }, [replay])
  const api = useMemo<EnterAnimApi>(() => ({ nextIndex, epoch }), [nextIndex, epoch])
  return <EnterAnimContext.Provider value={api}>{children}</EnterAnimContext.Provider>
}

/** 兼容旧名字（设置页那边一直按 Provider 引用） */
export const EnterAnimProvider = EnterAnimScope

/** 入场动画样式；在组件顶层调用一次即可 */
export const useEnterAnimStyle = () => {
  const api = useContext(EnterAnimContext)
  // Lazy allocation keeps the stagger index stable across re-renders and replays.
  const indexRef = useRef<number | null>(null)
  if (indexRef.current == null) indexRef.current = api ? api.nextIndex() : 0
  const index = indexRef.current
  const epoch = api ? api.epoch : 0
  const anim = useRef(new Animated.Value(0)).current

  // Reset before paint so a replay never shows one frame of the finished state.
  useLayoutEffect(() => {
    anim.setValue(0)
  }, [anim, epoch])

  useEffect(() => {
    const delay = Math.min(index * STEP_MS, MAX_DELAY_MS)
    const animation = Animated.sequence([
      Animated.delay(delay),
      Animated.timing(anim, {
        toValue: 1,
        duration: DURATION_MS,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }),
    ])
    animation.start()
    return () => animation.stop()
  }, [anim, index, epoch])

  const scale = anim.interpolate({ inputRange: [0, 1], outputRange: [SCALE_FROM, 1] })
  return { opacity: anim, transform: [{ scale }] }
}

/** 把一个块包成入场块（适合内联在 render prop / 列表头里，不能直接调 hook 的地方） */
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

/**
 * 整页入场容器：
 * - `active` 由调用方给（pager 页用 `navActiveId === 'nav_xxx'`）；
 * - 第一次挂载也播一次；之后每次 false → true 重播。
 */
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
