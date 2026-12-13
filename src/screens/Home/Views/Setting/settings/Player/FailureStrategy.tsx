import { memo, useCallback, useMemo, useRef, useState } from 'react'
import { PanResponder, StyleSheet, View } from 'react-native'
import Animated, {
  cancelAnimation,
  makeMutable,
  useAnimatedStyle,
  withSpring,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated'

import Text from '@/components/common/Text'
import { updateSetting } from '@/core/common'
import { useI18n } from '@/lang'
import { useSettingValue } from '@/store/setting/hook'
import SubTitle from '../../components/SubTitle'
import { useAk } from '../../prts/useAk'
import IsEnableFailureStrategy from './IsEnableFailureStrategy'
import { AK_MONO } from './mono'

const DEFAULT_STRATEGY = ['lowerQuality', 'togglePlatform', 'playNext', 'toggleSource']

const LONG_PRESS_MS = 350
const DRAG_CANCEL_THRESHOLD = 6

interface DragAnim {
  translateY: SharedValue<number>
  scale: SharedValue<number>
  opacity: SharedValue<number>
}

const createAnim = (): DragAnim => ({
  translateY: makeMutable(0),
  scale: makeMutable(1),
  opacity: makeMutable(1),
})

const Grip = memo(({ color }: { color: string }) => {
  const { s } = useAk()
  return (
    <View style={{ width: s(9), height: s(9), justifyContent: 'space-between' }}>
      <View style={{ height: s(1), backgroundColor: color }} />
      <View style={{ height: s(1), backgroundColor: color }} />
      <View style={{ height: s(1), backgroundColor: color }} />
    </View>
  )
})

const StrategyItem = memo(
  ({
    item,
    index,
    isDragSource,
    translateY,
    scale,
    opacity,
    zIndex,
    isDisabled,
    isLast,
    onLayoutHeight,
    onLongPressStart,
    onDragMove,
    onDragRelease,
    onDragCancel,
  }: {
    item: { key: string; label: string }
    index: number
    isDragSource: boolean
    translateY: SharedValue<number>
    scale: SharedValue<number>
    opacity: SharedValue<number>
    zIndex: number
    isDisabled: boolean
    isLast: boolean
    onLayoutHeight: (index: number, height: number) => void
    onLongPressStart: (index: number) => void
    onDragMove: (dy: number) => void
    onDragRelease: () => void
    onDragCancel: () => void
  }) => {
    const { ak, s } = useAk()
    const longPressTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
    const isActivatedRef = useRef(false)

    const onLongPressStartRef = useRef(onLongPressStart)
    const onDragMoveRef = useRef(onDragMove)
    const onDragReleaseRef = useRef(onDragRelease)
    const onDragCancelRef = useRef(onDragCancel)
    onLongPressStartRef.current = onLongPressStart
    onDragMoveRef.current = onDragMove
    onDragReleaseRef.current = onDragRelease
    onDragCancelRef.current = onDragCancel

    const clearLongPressTimer = () => {
      if (longPressTimer.current != null) {
        clearTimeout(longPressTimer.current)
        longPressTimer.current = null
      }
    }

    const panResponder = useMemo(
      () =>
        PanResponder.create({
          onStartShouldSetPanResponder: () => true,
          onStartShouldSetPanResponderCapture: () => true,
          onMoveShouldSetPanResponder: (_e, gs) => {
            if (!isActivatedRef.current) return false
            return Math.abs(gs.dy) > 1 || Math.abs(gs.dx) > 1
          },
          onMoveShouldSetPanResponderCapture: (_e, gs) => {
            if (!isActivatedRef.current) return false
            return Math.abs(gs.dy) > 2
          },
          onPanResponderGrant: () => {
            clearLongPressTimer()
            isActivatedRef.current = false
            longPressTimer.current = setTimeout(() => {
              longPressTimer.current = null
              isActivatedRef.current = true
              onLongPressStartRef.current(index)
            }, LONG_PRESS_MS)
          },
          onPanResponderMove: (_e, gs) => {
            if (!isActivatedRef.current) {
              if (
                Math.abs(gs.dy) > DRAG_CANCEL_THRESHOLD ||
                Math.abs(gs.dx) > DRAG_CANCEL_THRESHOLD
              ) {
                clearLongPressTimer()
              }
              return
            }
            onDragMoveRef.current(gs.dy)
          },
          onPanResponderRelease: () => {
            clearLongPressTimer()
            if (isActivatedRef.current) {
              isActivatedRef.current = false
              onDragReleaseRef.current()
            }
          },
          onPanResponderTerminate: () => {
            clearLongPressTimer()
            if (isActivatedRef.current) {
              isActivatedRef.current = false
              onDragCancelRef.current()
            }
          },
          onPanResponderTerminationRequest: () => !isActivatedRef.current,
        }),
      [index]
    )

    const itemStyle = useAnimatedStyle(() => ({
      opacity: opacity.value,
      transform: isDragSource
        ? [{ translateY: translateY.value }, { scale: scale.value }]
        : [{ translateY: translateY.value }],
    }))

    return (
      <Animated.View
        onLayout={(e) => onLayoutHeight(index, e.nativeEvent.layout.height)}
        style={[
          {
            flexDirection: 'row',
            alignItems: 'center',
            paddingHorizontal: s(12),
            paddingVertical: s(11),
            borderBottomWidth: isLast ? 0 : StyleSheet.hairlineWidth,
            borderBottomColor: ak.borderSubtle,
            backgroundColor: isDragSource ? ak.accentSubtle : 'transparent',
            zIndex,
          },
          itemStyle,
        ]}
      >
        <Text
          size={10}
          color={isDisabled ? ak.fgSubtle : ak.accent}
          style={{
            width: s(18),
            fontFamily: AK_MONO,
            letterSpacing: s(10) * 0.08,
          }}
        >
          {String(index + 1).padStart(2, '0')}
        </Text>
        <Text
          size={15}
          color={isDisabled ? ak.fgSubtle : ak.fg}
          numberOfLines={1}
          style={{ flex: 1 }}
        >
          {item.label}
        </Text>
        <View
          style={{ paddingLeft: s(10), paddingVertical: s(6) }}
          {...panResponder.panHandlers}
        >
          <Grip color={isDisabled ? ak.fgSubtle : ak.fgMuted} />
        </View>
      </Animated.View>
    )
  }
)

export default memo(() => {
  const t = useI18n()
  const { ak, s } = useAk()
  const failureStrategy = useSettingValue('player.failureStrategy')
  const isEnableAutoToggleSource = useSettingValue('player.enableAutoToggleSource')

  const strategyList = useMemo(() => {
    const labelMap: Record<string, string> = {
      togglePlatform: t('setting_play_failure_toggle_platform'),
      lowerQuality: t('setting_play_failure_lower_quality'),
      toggleSource: t('setting_play_failure_toggle_source'),
      playNext: t('setting_play_failure_play_next'),
    }
    return (failureStrategy || DEFAULT_STRATEGY).map((key) => ({
      key,
      label: labelMap[key] || key,
    }))
  }, [failureStrategy, t])

  const heightsRef = useRef<number[]>([])
  const animsRef = useRef<DragAnim[]>([])
  const [draggingIndex, setDraggingIndex] = useState<number | null>(null)
  const draggingIndexRef = useRef<number | null>(null)
  const targetIndexRef = useRef<number | null>(null)
  const lastTargetRef = useRef<number | null>(null)

  if (animsRef.current.length !== strategyList.length) {
    if (animsRef.current.length < strategyList.length) {
      for (let i = animsRef.current.length; i < strategyList.length; i++) {
        animsRef.current.push(createAnim())
      }
    } else {
      animsRef.current.length = strategyList.length
    }
    heightsRef.current.length = strategyList.length
  }

  const handleLayoutHeight = useCallback((index: number, height: number) => {
    heightsRef.current[index] = height
  }, [])

  const resetAllAnims = useCallback(() => {
    for (const anim of animsRef.current) {
      cancelAnimation(anim.translateY)
      cancelAnimation(anim.scale)
      cancelAnimation(anim.opacity)
      anim.translateY.value = 0
      anim.scale.value = 1
      anim.opacity.value = 1
    }
  }, [])

  const handleLongPressStart = useCallback((index: number) => {
    draggingIndexRef.current = index
    targetIndexRef.current = index
    lastTargetRef.current = index
    setDraggingIndex(index)
    const anim = animsRef.current[index]
    if (!anim) return
    anim.scale.value = withSpring(1.02, { damping: 14, stiffness: 200 })
    anim.opacity.value = withTiming(0.92, { duration: 120 })
  }, [])

  const computeTargetIndex = useCallback((from: number, dy: number) => {
    const heights = heightsRef.current
    const n = heights.length
    if (n === 0) return from

    const cumulative: number[] = []
    let acc = 0
    for (let i = 0; i < n; i++) {
      cumulative.push(acc)
      acc += heights[i] ?? 0
    }
    const draggedHeight = heights[from] ?? 0
    const originalTop = cumulative[from] ?? 0
    const newCenter = originalTop + dy + draggedHeight / 2

    let target = from
    let minDist = Infinity
    for (let i = 0; i < n; i++) {
      const itemCenter = (cumulative[i] ?? 0) + (heights[i] ?? 0) / 2
      const dist = Math.abs(itemCenter - newCenter)
      if (dist < minDist) {
        minDist = dist
        target = i
      }
    }
    return target
  }, [])

  const animateLayout = useCallback((from: number, to: number) => {
    const heights = heightsRef.current
    const draggedHeight = heights[from] ?? 0
    if (draggedHeight <= 0) return
    for (let i = 0; i < animsRef.current.length; i++) {
      if (i === from) continue
      const anim = animsRef.current[i]
      let target = 0
      if (from < to) {
        if (i > from && i <= to) target = -draggedHeight
      } else if (from > to) {
        if (i >= to && i < from) target = draggedHeight
      }
      anim.translateY.value = withSpring(target, { damping: 18, stiffness: 220 })
    }
  }, [])

  const handleDragMove = useCallback(
    (dy: number) => {
      const from = draggingIndexRef.current
      if (from == null) return
      const anim = animsRef.current[from]
      if (anim) anim.translateY.value = dy
      const target = computeTargetIndex(from, dy)
      targetIndexRef.current = target
      if (target !== lastTargetRef.current) {
        lastTargetRef.current = target
        animateLayout(from, target)
      }
    },
    [computeTargetIndex, animateLayout]
  )

  const handleDragRelease = useCallback(() => {
    const from = draggingIndexRef.current
    const to = targetIndexRef.current ?? from
    draggingIndexRef.current = null
    targetIndexRef.current = null
    lastTargetRef.current = null
    if (from == null) return
    const needsReorder = to != null && to !== from
    if (needsReorder) {
      const next = [...strategyList]
      const [moved] = next.splice(from, 1)
      if (moved) {
        next.splice(to, 0, moved)
        const newOrder = next.map((item) => item.key)
        updateSetting({ 'player.failureStrategy': newOrder })
      }
    }
    setTimeout(resetAllAnims, 100)
    setDraggingIndex(null)
  }, [strategyList, resetAllAnims])

  const handleDragCancel = useCallback(() => {
    draggingIndexRef.current = null
    targetIndexRef.current = null
    setDraggingIndex(null)
    resetAllAnims()
  }, [resetAllAnims])

  return (
    <SubTitle
      title={t('setting_play_failure_strategy')}
      titleEn="Priority"
      collapsible
      sectionId="setting_player_failure_strategy"
    >
      <View style={{ paddingBottom: s(12) }}>
        <IsEnableFailureStrategy last />
        <View
          style={{
            marginTop: s(8),
            marginHorizontal: s(12),
            borderWidth: StyleSheet.hairlineWidth,
            borderColor: ak.border,
            backgroundColor: ak.surface2,
          }}
        >
          {strategyList.map((item, index) => {
            const anim = animsRef.current[index] ?? createAnim()
            const isDragSource = draggingIndex === index
            return (
              <StrategyItem
                key={item.key}
                item={item}
                index={index}
                isDragSource={isDragSource}
                translateY={anim.translateY}
                scale={anim.scale}
                opacity={anim.opacity}
                zIndex={isDragSource ? 10 : 1}
                isDisabled={item.key === 'toggleSource' && !isEnableAutoToggleSource}
                isLast={index === strategyList.length - 1}
                onLayoutHeight={handleLayoutHeight}
                onLongPressStart={handleLongPressStart}
                onDragMove={handleDragMove}
                onDragRelease={handleDragRelease}
                onDragCancel={handleDragCancel}
              />
            )
          })}
        </View>
      </View>
    </SubTitle>
  )
})
