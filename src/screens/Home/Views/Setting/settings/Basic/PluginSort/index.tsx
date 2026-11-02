import {
  forwardRef,
  useCallback,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from 'react'
import { Animated, PanResponder, ScrollView, TouchableOpacity, View } from 'react-native'

import Modal, { type ModalType } from '@/components/common/Modal'
import Text from '@/components/common/Text'
import { SvgIcon } from '@/components/common/SvgIcon'
import { useStatusbarHeight } from '@/store/common/hook'
import { useTheme } from '@/store/theme/hook'
import { useI18n } from '@/lang'
import { useUserApiList } from '@/store/userApi'
import { reorderUserApi } from '@/core/userApi'
import { createStyle } from '@/utils/tools'

interface DragAnim {
  translateY: Animated.Value
  opacity: Animated.Value
}

const createAnim = (): DragAnim => ({
  translateY: new Animated.Value(0),
  opacity: new Animated.Value(1),
})

export interface PluginSortType {
  show: () => void
}

interface RowProps {
  index: number
  name: string
  version: string
  anim: DragAnim
  zIndex: number
  isDragSource: boolean
  onHeight: (index: number, height: number) => void
  onDragStart: (index: number) => void
  onDragMove: (index: number, dy: number) => void
  onDragEnd: (index: number) => void
}

const SortRow = ({
  index,
  name,
  version,
  anim,
  zIndex,
  isDragSource,
  onHeight,
  onDragStart,
  onDragMove,
  onDragEnd,
}: RowProps) => {
  const theme = useTheme()

  const panResponder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: () => true,
        onPanResponderGrant: () => onDragStart(index),
        onPanResponderMove: (_e, gs) => onDragMove(index, gs.dy),
        onPanResponderRelease: () => onDragEnd(index),
        onPanResponderTerminate: () => onDragEnd(index),
        onPanResponderTerminationRequest: () => false,
      }),
    [index, onDragStart, onDragMove, onDragEnd]
  )

  return (
    <Animated.View
      onLayout={(e) => onHeight(index, e.nativeEvent.layout.height)}
      style={[
        styles.row,
        {
          backgroundColor: isDragSource
            ? theme['c-primary-background-active']
            : theme['c-surface'],
          opacity: anim.opacity,
          zIndex,
          elevation: isDragSource ? 4 : 0,
          transform: [{ translateY: anim.translateY }],
        },
      ]}
    >
      <Text size={15} numberOfLines={1} style={styles.name}>
        {name}
      </Text>
      {version ? (
        <Text size={12} color={theme['c-font-label']} style={styles.version}>
          {version}
        </Text>
      ) : null}
      <View style={styles.handle} {...panResponder.panHandlers}>
        <SvgIcon name="drag-handle" color={theme['c-font-label']} size={22} />
      </View>
    </Animated.View>
  )
}

export default forwardRef<PluginSortType, {}>((props, ref) => {
  const t = useI18n()
  const theme = useTheme()
  const statusBarHeight = useStatusbarHeight()
  const plugins = useUserApiList()

  const modalRef = useRef<ModalType>(null)
  const [visible, setVisible] = useState(false)
  const [draggingIndex, setDraggingIndex] = useState<number | null>(null)

  const heightsRef = useRef<number[]>([])
  const animsRef = useRef<DragAnim[]>([])
  const draggingRef = useRef<number | null>(null)
  const targetRef = useRef<number | null>(null)
  const lastTargetRef = useRef<number | null>(null)

  if (animsRef.current.length !== plugins.length) {
    if (animsRef.current.length < plugins.length) {
      for (let i = animsRef.current.length; i < plugins.length; i++) {
        animsRef.current.push(createAnim())
      }
    } else {
      animsRef.current.length = plugins.length
    }
    heightsRef.current.length = plugins.length
  }

  useImperativeHandle(ref, () => ({
    show() {
      setVisible(true)
      requestAnimationFrame(() => {
        modalRef.current?.setVisible(true)
      })
    },
  }))

  const handleHeight = useCallback((index: number, height: number) => {
    heightsRef.current[index] = height
  }, [])

  const resetAllAnims = useCallback(() => {
    for (const anim of animsRef.current) {
      anim.translateY.stopAnimation()
      anim.opacity.stopAnimation()
      anim.translateY.setValue(0)
      anim.opacity.setValue(1)
    }
  }, [])

  const handleDragStart = useCallback((index: number) => {
    draggingRef.current = index
    targetRef.current = index
    lastTargetRef.current = index
    setDraggingIndex(index)
    const anim = animsRef.current[index]
    if (anim) {
      Animated.timing(anim.opacity, { toValue: 0.92, duration: 120, useNativeDriver: true }).start()
    }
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
    const newCenter = (cumulative[from] ?? 0) + dy + draggedHeight / 2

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
    const draggedHeight = heightsRef.current[from] ?? 0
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
      Animated.spring(anim.translateY, {
        toValue: target,
        useNativeDriver: true,
        friction: 9,
        tension: 70,
      }).start()
    }
  }, [])

  const handleDragMove = useCallback(
    (from: number, dy: number) => {
      if (draggingRef.current == null) return
      const anim = animsRef.current[from]
      if (anim) anim.translateY.setValue(dy)
      const target = computeTargetIndex(from, dy)
      targetRef.current = target
      if (target !== lastTargetRef.current) {
        lastTargetRef.current = target
        animateLayout(from, target)
      }
    },
    [computeTargetIndex, animateLayout]
  )

  const handleDragEnd = useCallback(() => {
    const from = draggingRef.current
    const to = targetRef.current ?? from
    draggingRef.current = null
    targetRef.current = null
    lastTargetRef.current = null
    setDraggingIndex(null)
    if (from == null) return

    if (to != null && to !== from) {
      const next = [...plugins]
      const [moved] = next.splice(from, 1)
      if (moved) {
        next.splice(to, 0, moved)
        void reorderUserApi(next)
      }
    }
    setTimeout(resetAllAnims, 100)
  }, [plugins, resetAllAnims])

  const close = () => {
    modalRef.current?.setVisible(false)
  }

  return visible ? (
    <Modal
      ref={modalRef}
      bgHide={false}
      keyHide
      statusBarPadding={false}
      bgColor="rgba(0,0,0,0.35)"
      onHide={() => setVisible(false)}
    >
      <View
        style={[
          styles.page,
          {
            /*
              ⚠️ 2026-11-02 用户：「打开插件管理时，排序界面和插件管理同时显示、上下叠层混合」。
              根因：`c-main-background` 在自定义背景主题下是**半透明**（`#0000001F`，12% 黑），
              而这是个盖满全屏的 Modal —— 半透明等于没盖，底下的插件管理页整块透上来。
              用 `c-page-base`（根底 + 内容底**压实**后的不透明色），这才是"盖住"该有的样子。
            */
            backgroundColor: theme['c-page-base'],
            paddingTop: statusBarHeight + 8,
          },
        ]}
      >
        <View style={styles.header}>
          <Text size={20} style={styles.title}>
            {t('plugin_sort_title')}
          </Text>
          <TouchableOpacity
            onPress={close}
            activeOpacity={0.7}
            accessibilityRole="button"
            accessibilityLabel={t('plugin_sort_done')}
          >
            <Text size={15} color={theme['c-primary']}>
              {t('plugin_sort_done')}
            </Text>
          </TouchableOpacity>
        </View>
        <Text size={13} color={theme['c-font-label']} style={styles.hint}>
          {t('user_api_reorder_tip')}
        </Text>
        <ScrollView
          style={styles.scroll}
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="always"
          scrollEnabled={draggingIndex == null}
        >
          {plugins.map((plugin, index) => (
            <SortRow
              key={plugin.id}
              index={index}
              name={plugin.name}
              version={plugin.version}
              anim={animsRef.current[index] ?? createAnim()}
              zIndex={draggingIndex === index ? 10 : 1}
              isDragSource={draggingIndex === index}
              onHeight={handleHeight}
              onDragStart={handleDragStart}
              onDragMove={handleDragMove}
              onDragEnd={handleDragEnd}
            />
          ))}
        </ScrollView>
      </View>
    </Modal>
  ) : null
})

const styles = createStyle({
  page: {
    flex: 1,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  title: {
    flex: 1,
    fontWeight: '600',
  },
  hint: {
    paddingHorizontal: 16,
    marginBottom: 6,
  },
  scroll: {
    flex: 1,
  },
  scrollContent: {
    paddingHorizontal: 12,
    paddingBottom: 40,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 10,
    paddingVertical: 14,
    paddingHorizontal: 8,
    marginTop: 8,
  },
  handle: {
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  name: {
    flex: 1,
    paddingLeft: 10,
    paddingRight: 10,
  },
  version: {
    marginRight: 4,
  },
})
