import { forwardRef, useCallback, useImperativeHandle, useMemo, useRef, useState } from 'react'
import {
  Animated,
  ImageBackground,
  PanResponder,
  ScrollView,
  StyleSheet,
  TouchableOpacity,
  View,
} from 'react-native'

import Modal, { type ModalType } from '@/components/common/Modal'
import Text from '@/components/common/Text'
import { SvgIcon } from '@/components/common/SvgIcon'
import { defaultHeaders } from '@/components/common/Image'
import { useBgPic, useStatusbarHeight } from '@/store/common/hook'
import { useSettingValue } from '@/store/setting/hook'
import { useSurface, useTheme } from '@/store/theme/hook'
import { useI18n } from '@/lang'
import { useUserApiList } from '@/store/userApi'
import { reorderUserApi } from '@/core/userApi'
import { createStyle } from '@/utils/tools'
import { useWindowSize } from '@/utils/hooks'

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
  // 行卡片面：与侧栏 / 我的 / 下载页同一个玻璃纱
  const surface = useSurface()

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
            : surface.surface,
          borderColor: surface.border,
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
        <Text
          size={12}
          color={theme['c-font-label']}
          // 版本号可能是一整段说明（`v3.2.8 #1，优化 kw、tx；2、优化 kg…`），必须截断
          numberOfLines={1}
          style={styles.version}
        >
          {version}
        </Text>
      ) : null}
      {/*
        ⚠️ 2026-11-03 用户：「文字太长把排序按钮挤掉了」。
        三处一起约束，拖拽把手才不会被挤出屏幕：
          · 名字：`flex:1 + minWidth:0`（可压缩，省略号）
          · 版本：`flexShrink:1 + maxWidth:45% + numberOfLines=1`
          · 把手：`flexShrink:0`（永不压缩）
      */}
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
  // 当前窗口尺寸（判断横竖屏取哪张壁纸，必须放在所有 return 之前）
  const { width: windowWidth, height: windowHeight } = useWindowSize()
  const plugins = useUserApiList()
  /*
    ⚠️ 2026-11-03 用户：「插件排序界面连个背景都没有，给它加个正常的背景」。
    原来整页只有一层 `c-page-base`（不透明实色），插件管理页的壁纸在这里完全消失，
    看起来就是"没背景的一块黑板"。现在照普通页面 / 侧栏那三层来：
      根底 → 页面底 → 背景图（透明度 / 模糊度取主题）
  */
  const customBgPicPath = useSettingValue('theme.customBgPicPath')
  const dynamicBgGlobal = useSettingValue('theme.dynamicBgGlobal')
  const dynamicPic = useBgPic()
  const pic = customBgPicPath || (dynamicBgGlobal ? dynamicPic : null)
  /*
    ⚠️ 2026-11-03：原来写死横屏优先（`landscape || portrait`），竖屏也会拿到横屏图。
    按实际方向取，和主界面背景一致。
  */
  const isLandscapeNow = windowWidth > windowHeight
  const themeBg = isLandscapeNow
    ? theme['bg-image-landscape'] || theme['bg-image']
    : theme['bg-image'] || theme['bg-image-landscape']
  const bgSource = pic
    ? { uri: pic, headers: defaultHeaders }
    : typeof themeBg === 'string' && themeBg
      ? { uri: themeBg, headers: defaultHeaders }
      : themeBg
  const picOpacity = theme['bg-opacity']
  const blur = theme['bg-blur']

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
              保持"盖住底下的插件管理页"（不透明），同时把**背景图**画出来 ——
              与侧栏 / 普通页面同一条链：根底 → 页面底 → 壁纸（主题模糊度 / 透明度）。
            */
            backgroundColor: theme['c-root-background'],
            paddingTop: statusBarHeight + 8,
          },
        ]}
      >
        <View
          pointerEvents="none"
          style={[StyleSheet.absoluteFill, { backgroundColor: theme['c-content-background'] }]}
        />
        {bgSource ? (
          <ImageBackground
            pointerEvents="none"
            style={[StyleSheet.absoluteFill, { opacity: picOpacity / 100 }]}
            source={bgSource}
            resizeMode="cover"
            blurRadius={blur}
          />
        ) : null}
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
    borderRadius: 11,
    // 与侧栏卡片同一圈 hairline 描边（颜色在渲染处由 surface.border 给）
    borderWidth: StyleSheet.hairlineWidth,
    paddingVertical: 14,
    paddingHorizontal: 8,
    marginTop: 8,
  },
  handle: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    // 把手永不压缩：名字/版本再长也不能把它挤出去
    flexShrink: 0,
  },
  name: {
    flex: 1,
    // RN 里文本要能真正压缩，必须给 minWidth: 0，否则长单词会撑开一行
    minWidth: 0,
    paddingLeft: 10,
    paddingRight: 10,
  },
  version: {
    marginRight: 4,
    // 版本号最多占 45% 宽，超出用省略号；不再无限扩张
    maxWidth: '45%',
    flexShrink: 1,
    minWidth: 0,
    textAlign: 'right',
  },
})
