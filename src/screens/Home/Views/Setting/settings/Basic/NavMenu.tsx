import { memo, useMemo, useState, useCallback, useRef, useEffect } from 'react'
import { StyleSheet, View, Animated, PanResponder, ScrollView } from 'react-native'
import Text from '@/components/common/Text'
import CheckBox from '@/components/common/CheckBox'
import { useSettingValue } from '@/store/setting/hook'
import { useI18n } from '@/lang'
import { updateSetting } from '@/core/common'
import { NAV_MENUS, NAV_ID_Type, SIDEBAR_NAV_IDS } from '@/config/constant'
import { useTheme } from '@/store/theme/hook'
import { SvgIcon } from '@/components/common/SvgIcon'

const LONG_PRESS_MS = 350
const DRAG_CANCEL_THRESHOLD = 6

interface MenuItemData {
  id: string
  name: string
}

interface DragAnim {
  translateY: Animated.Value
  scale: Animated.Value
  opacity: Animated.Value
}

const createAnim = (): DragAnim => ({
  translateY: new Animated.Value(0),
  scale: new Animated.Value(1),
  opacity: new Animated.Value(1),
})

const SortableList = ({
  items: initialItems,
  onReorder,
  dragHint,
}: {
  items: MenuItemData[]
  onReorder: (from: number, to: number) => void
  dragHint?: string
}) => {
  const theme = useTheme()
  const subContainerOpacity = useSettingValue('theme.subContainerOpacity')
  const navStatus = useSettingValue('common.navStatus')

  const subContentBg = (theme['c-content-background'] as string) || 'rgb(255, 255, 255)'
  const subMatch = subContentBg.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/)
  const subRgb = subMatch ? `${subMatch[1]}, ${subMatch[2]}, ${subMatch[3]}` : '255, 255, 255'

  const itemsRef = useRef(initialItems)
  const [displayItems, setDisplayItems] = useState(initialItems)
  const heightsRef = useRef<number[]>([])
  const animsRef = useRef<DragAnim[]>([])
  const [draggingIndex, setDraggingIndex] = useState<number | null>(null)
  const draggingIndexRef = useRef<number | null>(null)
  const targetIndexRef = useRef<number | null>(null)
  const lastTargetRef = useRef<number | null>(null)

  useEffect(() => {
    if (!draggingIndexRef.current && draggingIndex === null) {
      itemsRef.current = initialItems
      setDisplayItems(initialItems)
    }
  }, [initialItems])

  const count = displayItems.length
  while (animsRef.current.length < count) animsRef.current.push(createAnim())
  if (animsRef.current.length > count) animsRef.current.length = count
  heightsRef.current.length = count

  const handleLayoutHeight = useCallback((index: number, height: number) => {
    heightsRef.current[index] = height
  }, [])

  const resetAllAnims = useCallback(() => {
    for (const anim of animsRef.current) {
      anim.translateY.stopAnimation()
      anim.scale.stopAnimation()
      anim.opacity.stopAnimation()
      anim.translateY.setValue(0)
      anim.scale.setValue(1)
      anim.opacity.setValue(1)
    }
  }, [])

  const handleLongPressStart = useCallback((index: number) => {
    draggingIndexRef.current = index
    targetIndexRef.current = index
    lastTargetRef.current = index
    setDraggingIndex(index)
    const anim = animsRef.current[index]
    if (!anim) return
    Animated.parallel([
      Animated.spring(anim.scale, { toValue: 1.03, useNativeDriver: true, friction: 7 }),
      Animated.timing(anim.opacity, { toValue: 0.92, duration: 120, useNativeDriver: true }),
    ]).start()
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
      const dist = Math.abs((cumulative[i] ?? 0) + (heights[i] ?? 0) / 2 - newCenter)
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
      let target = 0
      if (from < to && i > from && i <= to) target = -draggedHeight
      else if (from > to && i >= to && i < from) target = draggedHeight
      Animated.spring(animsRef.current[i].translateY, {
        toValue: target,
        useNativeDriver: true,
        friction: 9,
        tension: 70,
      }).start()
    }
  }, [])

  const handleDragMove = useCallback(
    (dy: number) => {
      const from = draggingIndexRef.current
      if (from == null) return
      const anim = animsRef.current[from]
      if (anim) anim.translateY.setValue(dy)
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
    if (to != null && to !== from) {
      const next = [...displayItems]
      const [moved] = next.splice(from, 1)
      if (moved) {
        next.splice(to, 0, moved)
        setDisplayItems(next)
        itemsRef.current = next
        onReorder(from, to)
      }
    }
    setTimeout(resetAllAnims, 100)
    setDraggingIndex(null)
  }, [displayItems, onReorder, resetAllAnims])

  const handleDragCancel = useCallback(() => {
    draggingIndexRef.current = null
    targetIndexRef.current = null
    lastTargetRef.current = null
    setDraggingIndex(null)
    resetAllAnims()
  }, [resetAllAnims])

  return (
    <View
      style={{
        overflow: 'hidden',
        borderRadius: 8,
        backgroundColor: `rgba(${subRgb}, ${(subContainerOpacity ?? 100) / 100})`,
      }}
    >
      <View style={styles.menuList}>
        {displayItems.map((item, idx) => {
          const anim = animsRef.current[idx] ?? createAnim()
          const isDragSource = draggingIndex === idx
          return (
            <DraggableItem
              key={item.id + idx}
              item={item}
              index={idx}
              isChecked={navStatus[item.id as NAV_ID_Type] ?? true}
              isDragging={draggingIndex != null}
              isDragSource={isDragSource}
              translateY={anim.translateY}
              scale={anim.scale}
              opacity={anim.opacity}
              zIndex={isDragSource ? 10 : 1}
              onLayoutHeight={handleLayoutHeight}
              onLongPressStart={handleLongPressStart}
              onDragMove={handleDragMove}
              onDragRelease={handleDragRelease}
              onDragCancel={handleDragCancel}
              onToggle={(id: string, check: boolean) =>
                updateSetting({
                  'common.navStatus': { ...navStatus, [id as NAV_ID_Type]: check },
                })
              }
              dragHandleHint={dragHint || ''}
            />
          )
        })}
      </View>
    </View>
  )
}

const DraggableItem = memo(
  ({
    item,
    index,
    isChecked,
    isDragging,
    isDragSource,
    translateY,
    scale,
    opacity,
    zIndex,
    onLayoutHeight,
    onLongPressStart,
    onDragMove,
    onDragRelease,
    onDragCancel,
    onToggle,
    dragHandleHint,
  }: any) => {
    const theme = useTheme()
    const t = useI18n()
    const longPressTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
    const isActivatedRef = useRef(false)

    const clearLongPressTimer = () => {
      if (longPressTimer.current != null) {
        clearTimeout(longPressTimer.current)
        longPressTimer.current = null
      }
    }
    useEffect(
      () => () => {
        clearLongPressTimer()
      },
      []
    )

    const panResponder = useMemo(
      () =>
        PanResponder.create({
          onStartShouldSetPanResponder: () => true,
          onStartShouldSetPanResponderCapture: () => true,
          onMoveShouldSetPanResponder: (_e: any, gs: any) => {
            if (!isActivatedRef.current) return false
            return Math.abs(gs.dy) > 1 || Math.abs(gs.dx) > 1
          },
          onMoveShouldSetPanResponderCapture: (_e: any, gs: any) => {
            if (!isActivatedRef.current) return false
            return Math.abs(gs.dy) > 2
          },
          onPanResponderGrant: () => {
            clearLongPressTimer()
            isActivatedRef.current = false
            longPressTimer.current = setTimeout(() => {
              longPressTimer.current = null
              isActivatedRef.current = true
              onLongPressStart(index)
            }, LONG_PRESS_MS)
          },
          onPanResponderMove: (_e: any, gs: any) => {
            if (!isActivatedRef.current) {
              if (
                Math.abs(gs.dy) > DRAG_CANCEL_THRESHOLD ||
                Math.abs(gs.dx) > DRAG_CANCEL_THRESHOLD
              )
                clearLongPressTimer()
              return
            }
            onDragMove(gs.dy)
          },
          onPanResponderRelease: () => {
            clearLongPressTimer()
            if (isActivatedRef.current) {
              isActivatedRef.current = false
              onDragRelease()
            }
          },
          onPanResponderTerminate: () => {
            clearLongPressTimer()
            if (isActivatedRef.current) {
              isActivatedRef.current = false
              onDragCancel()
            }
          },
          onPanResponderTerminationRequest: () => !isActivatedRef.current,
        }),
      [index, onLongPressStart, onDragMove, onDragRelease, onDragCancel]
    )

    const transform = isDragSource ? [{ translateY }, { scale }] : [{ translateY }]

    return (
      <Animated.View
        onLayout={(e) => onLayoutHeight(index, e.nativeEvent.layout.height)}
        style={[
          styles.menuItem,
          {
            backgroundColor: isDragSource ? theme['c-primary-background-active'] : 'transparent',
            opacity,
            transform,
            zIndex,
            elevation: isDragSource ? 8 : 0,
            shadowOpacity: isDragSource ? 0.25 : 0,
            shadowColor: '#000',
            shadowOffset: { width: 0, height: 2 },
            shadowRadius: 4,
          },
        ]}
      >
        <View style={styles.menuInfo}>
          <View style={styles.dragHandle} {...panResponder.panHandlers}>
            <SvgIcon name="drag-handle" color={theme['c-font-label']} size={24} />
          </View>
          <Text style={[styles.menuName, { color: theme['c-font'] }]}>{item.name}</Text>
          {isChecked !== undefined && (
            <CheckBox
              check={isChecked}
              label=""
              disabled={item.id === 'nav_setting'}
              onChange={(check) => onToggle(item.id, check)}
            />
          )}
        </View>
        {isDragSource ? (
          <Text size={11} color={theme['c-font-label']} style={styles.dragHint}>
            {dragHandleHint}
          </Text>
        ) : null}
      </Animated.View>
    )
  }
)

export default memo(() => {
  const t = useI18n()
  const navOrder = useSettingValue('common.navOrder')
  const uiLayout = useSettingValue('list.uiLayout')

  const items = useMemo((): MenuItemData[] => {
    const isV2OrV3 = uiLayout === 'v2' || uiLayout === 'v3'
    const allowedIds: Partial<Record<NAV_ID_Type, boolean>> = {
      nav_search: true,
      // v3 的两个入口（2026-10-30 用户要求）：首页（nav_love → 样式四 HomePage）、
      // 榜单（nav_top → 样式四 LeaderboardPage）
      nav_love: true,
      nav_my_playlist: true,
      nav_xiaoai: true,
      nav_local_music: uiLayout !== 'v2',
      nav_songlist: !isV2OrV3,
      nav_top: uiLayout !== 'v2',
      nav_onedrive: true,
      nav_setting: true,
    }
    return (navOrder || [])
      .filter((id, index, order) => allowedIds[id] && order.indexOf(id) === index)
      .map((id) => ({
        id,
        name:
          id === 'nav_my_playlist'
            ? uiLayout === 'v3'
              ? // 2026-10-30：v3 这一项已整页换成样式四的「我的」页，名字跟着改，
                // 否则设置里还叫「音乐库」而页面上写「我的」
                t('bottom_nav_mine')
              : t('nav_online_playlist')
            : id === 'nav_love' && uiLayout === 'v3'
              ? // v3 的 nav_love 打开样式四首页，抽屉/顶栏/设置三处都叫「首页」
                '首页'
              : id === 'nav_top' && uiLayout === 'v3'
                ? // v3 的 nav_top 打开样式四榜单页；t('nav_top') 是「排行榜」，与底栏「榜单」对齐
                  '榜单'
                : id === 'nav_onedrive'
                  ? t('nav_drive')
                  : t(id as any),
      }))
  }, [navOrder, t, uiLayout])

  const handleReorder = useCallback(
    (from: number, to: number) => {
      const reordered = [...items]
      const [moved] = reordered.splice(from, 1)
      if (!moved) return
      reordered.splice(to, 0, moved)
      updateSetting({ 'common.navOrder': reordered.map((item) => item.id as NAV_ID_Type) })
    },
    [items]
  )

  return (
    <View style={styles.container}>
      <ScrollView keyboardShouldPersistTaps="always">
        <SortableList
          items={items}
          onReorder={handleReorder}
          dragHint={t('setting_basic_nav_menu_reorder_tip')}
        />
      </ScrollView>
    </View>
  )
})

const styles = StyleSheet.create({
  container: { flex: 1 },
  menuList: { overflow: 'hidden' },
  menuItem: {
    paddingVertical: 12,
    paddingHorizontal: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: 'rgba(128, 128, 128, 0.2)',
    borderRadius: 8,
  },
  menuInfo: {
    flex: 1,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  menuName: { fontSize: 16, flex: 1, paddingLeft: 10 },
  dragHandle: {
    paddingHorizontal: 6,
    paddingVertical: 6,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dragHint: { marginTop: 2, textAlign: 'center' },
})
