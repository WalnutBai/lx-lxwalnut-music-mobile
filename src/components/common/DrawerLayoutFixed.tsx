import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState } from 'react'
import {
  DrawerLayoutAndroid,
  type DrawerLayoutAndroidProps,
  View,
  type LayoutChangeEvent,
  useWindowDimensions,
} from 'react-native'
import { usePageVisible, useBgPic } from '@/store/common/hook'
import { useSettingValue } from '@/store/setting/hook'
import { type COMPONENT_IDS } from '@/config/constant'

interface Props extends DrawerLayoutAndroidProps {
  visibleNavNames: COMPONENT_IDS[]
  widthPercentage: number
  widthPercentageMax?: number
}

export interface DrawerLayoutFixedType {
  openDrawer: () => void
  closeDrawer: () => void
  fixWidth: () => void
}

// 原生抽屉状态：0 Idle / 1 Dragging / 2 Settling（官方 DrawerLayoutAndroid 枚举）
type DrawerState = 'Idle' | 'Dragging' | 'Settling'
const DRAWER_STATE_MAP: DrawerState[] = ['Idle', 'Dragging', 'Settling']

// ===== 根治"侧边栏 0 宽卡死"的硬保证 =====
// 抽屉宽度硬下限：任何路径计算出的 drawerWidth 都不可能小于该值（1dp），
// 彻底杜绝"宽度为 0 → openDrawer 永久排队 → 竖屏下无法恢复"的卡死。
// 正常值（窗口宽 × 0.7 ≈ 250dp）远大于此，此常量只是数学上的非零保证。
const MIN_DRAWER_WIDTH = 1
// 容器 onLayout 上报的瞬时异常宽度阈值：小于该值的宽度视为导航转场 / 页面切换中间态的
// 布局抖动，直接忽略、不写入任何状态，避免极小宽度（如 1~2px）把抽屉宽度污染成 0。
const MIN_LAYOUT_WIDTH = 20
// 打开请求排队的最长等待：任何原因导致 openDrawer 排队（宽度异常 / 原生动画状态卡死），
// 超过该时长后强制复位状态机并直接调用原生打开，保证侧边栏"永远都能打开"。
const FORCE_OPEN_TIMEOUT = 400

// 统一日志前缀，方便 adb logcat 过滤：adb logcat | grep "[Drawer]"
const log = (tag: string, ...args: any[]) => {
  console.log(`[Drawer] ${tag} |`, ...args)
}

const DrawerLayoutFixed = forwardRef<DrawerLayoutFixedType, Props>(
  ({ visibleNavNames, widthPercentage, widthPercentageMax, children, ...props }, ref) => {
    const { width: winW } = useWindowDimensions()
    const drawerLayoutRef = useRef<DrawerLayoutAndroid>(null)

    // 统一计算抽屉宽度：一处定义，handleLayout / fixDrawerWidth / 窗口变化 三处调用，避免分散漏改。
    // 硬保证：任何输入（含 0、负数、NaN、极小宽度）的返回值都不可能 ≤ 0，从源头杜绝 drawerWidth=0。
    const calcDrawerWidth = useCallback(
      (containerWidth: number) => {
        if (!containerWidth || containerWidth <= 0 || !Number.isFinite(containerWidth)) {
          // 输入非法（首帧 0 宽 / 布局抖动）时返回硬下限而非 0，绝不让宽度被污染成 0
          return MIN_DRAWER_WIDTH
        }
        const wp = Math.floor(containerWidth * widthPercentage)
        const raw = widthPercentageMax && widthPercentageMax > 0 ? Math.min(wp, widthPercentageMax) : wp
        if (!Number.isFinite(raw) || raw <= 0) return MIN_DRAWER_WIDTH
        return raw
      },
      [widthPercentage, widthPercentageMax]
    )

    const [w, setW] = useState<number | `${number}%`>('100%')
    // 用窗口真实宽度初始化抽屉宽度，杜绝首帧 0 宽导致 drawerWidth 永久为 0 的卡死窗口
    const [drawerWidth, setDrawerWidth] = useState(() => calcDrawerWidth(winW))
    // 同步最新 drawerWidth 到 ref：排队超时兜底（forceOpen）里读到的永远是最新值，不受闭包旧值影响
    const drawerWidthRef = useRef(drawerWidth)
    const changedRef = useRef({ width: 0, changed: false })
    const fixTimerRef = useRef<NodeJS.Timeout | null>(null)
    // 打开请求排队超时定时器：任何排队都强制在 FORCE_OPEN_TIMEOUT 内完成打开
    const forceOpenTimerRef = useRef<NodeJS.Timeout | null>(null)

    // —— 抽屉状态机 & 打开请求排队 ——
    const drawerStateRef = useRef<DrawerState>('Idle')
    const pendingFixRef = useRef(false)
    const openPendingRef = useRef(false)

    const bgPic = useBgPic()
    const dynamicBg = useSettingValue('theme.dynamicBg')
    const sidebarDynamicBg = useSettingValue('theme.sidebarDynamicBg')

    // 实际执行宽度修复（100ms 延迟，避开导航转场）
    const runFixWidth = useCallback(() => {
      log('runFixWidth ENTER', 'changedWidth:', changedRef.current.width, 'changed:', changedRef.current.changed)
      if (!changedRef.current.width) {
        log('runFixWidth SKIP', 'changedRef.current.width is 0')
        return
      }
      if (fixTimerRef.current) clearTimeout(fixTimerRef.current)
      fixTimerRef.current = setTimeout(() => {
        fixTimerRef.current = null
        if (!changedRef.current.width) {
          log('runFixWidth TIMER SKIP', 'changedRef.current.width is 0')
          return
        }
        const newW = Math.max(changedRef.current.width - 1, MIN_DRAWER_WIDTH)
        const newDrawerW = calcDrawerWidth(changedRef.current.width)
        changedRef.current.changed = true
        setW(newW)
        setDrawerWidth(newDrawerW)
        log('runFixWidth TIMER EXEC', 'setW:', newW, 'setDrawerWidth:', newDrawerW, 'changedWidth:', changedRef.current.width)
      }, 100)
    }, [calcDrawerWidth])

    const fixDrawerWidth = useCallback(() => {
      log('fixDrawerWidth ENTER', 'drawerState:', drawerStateRef.current, 'changedWidth:', changedRef.current.width)
      // 抽屉正在显示 / 动画中时不立即重排，避免打断打开动画；记录待执行，回到 Idle 后补做
      if (drawerStateRef.current !== 'Idle') {
        pendingFixRef.current = true
        log('fixDrawerWidth DEFER', 'drawerState is', drawerStateRef.current, 'pendingFix set to true')
        return
      }
      runFixWidth()
    }, [runFixWidth])

    useEffect(() => {
      return () => {
        if (fixTimerRef.current) clearTimeout(fixTimerRef.current)
        if (forceOpenTimerRef.current) clearTimeout(forceOpenTimerRef.current)
      }
    }, [])

    // 同步最新 drawerWidth 到 ref，供排队超时兜底读取
    useEffect(() => {
      drawerWidthRef.current = drawerWidth
    }, [drawerWidth])

    // 窗口尺寸变化（旋转 / 分屏 / 多窗口）实时重算抽屉宽度，避免宽度陈旧
    const doOpen = useCallback(() => {
      log('doOpen', 'calling drawerLayoutRef.current?.openDrawer()')
      drawerLayoutRef.current?.openDrawer()
    }, [])

    // 排队超时强制打开：任何排队（宽度异常 / 原生动画状态卡死）最多等待 FORCE_OPEN_TIMEOUT，
    // 到点强制复位状态机、确保宽度有效后直接调用原生打开 —— 侧边栏"永远都能打开"的最后兜底
    const scheduleForceOpen = useCallback(() => {
      if (forceOpenTimerRef.current) clearTimeout(forceOpenTimerRef.current)
      forceOpenTimerRef.current = setTimeout(() => {
        forceOpenTimerRef.current = null
        if (!openPendingRef.current) return
        log('forceOpen TIMER', 'openPending flushed by timeout')
        openPendingRef.current = false
        drawerStateRef.current = 'Idle'
        // 兜底：此刻宽度若仍异常（理论不可达，calcDrawerWidth 已有硬下限），重建为有效宽度
        if (drawerWidthRef.current <= 0) {
          const fallbackW = calcDrawerWidth(winW)
          log('forceOpen TIMER FALLBACK', 'drawerWidth<=0, rebuild to:', fallbackW)
          setDrawerWidth(fallbackW)
        }
        // 延迟一帧等宽度属性同步到原生后再打开
        requestAnimationFrame(() => {
          log('forceOpen TIMER EXEC', 'calling doOpen')
          drawerLayoutRef.current?.openDrawer()
        })
      }, FORCE_OPEN_TIMEOUT)
    }, [calcDrawerWidth, winW])

    useEffect(() => {
      log('useEffect[winW]', 'winW:', winW, 'openPending:', openPendingRef.current, 'drawerState:', drawerStateRef.current)
      if (!winW) return
      const newW = calcDrawerWidth(winW) // calcDrawerWidth 已保证 ≥1，无需再 fallback
      setDrawerWidth(newW)
      log('useEffect[winW]', 'setDrawerWidth:', newW)
      if (openPendingRef.current) {
        if (forceOpenTimerRef.current) clearTimeout(forceOpenTimerRef.current)
        openPendingRef.current = false
        if (drawerStateRef.current !== 'Settling') {
          log('useEffect[winW]', 'flushing openPending, calling doOpen')
          doOpen()
        } else {
          // 仍在动画中：重新排强制打开超时，保证最终必然打开
          log('useEffect[winW]', 'Settling, re-scheduling forceOpen')
          scheduleForceOpen()
        }
      }
    }, [winW, calcDrawerWidth, doOpen, scheduleForceOpen])

    // drawerWidth 变有效时 flush openPendingRef（防止因首帧 0 宽 / 中间态 Settling 死锁）
    useEffect(() => {
      log('useEffect[drawerWidth]', 'drawerWidth:', drawerWidth, 'openPending:', openPendingRef.current, 'drawerState:', drawerStateRef.current)
      if (openPendingRef.current && drawerWidth > 0 && drawerStateRef.current !== 'Settling') {
        if (forceOpenTimerRef.current) clearTimeout(forceOpenTimerRef.current)
        openPendingRef.current = false
        log('useEffect[drawerWidth]', 'flushing openPending, calling doOpen')
        doOpen()
      }
    }, [drawerWidth, doOpen])

    useEffect(() => {
      log('useEffect[bgPic/dynamicBg/sidebarDynamicBg]', 'calling fixDrawerWidth')
      fixDrawerWidth()
    }, [bgPic, dynamicBg, sidebarDynamicBg, fixDrawerWidth])

    usePageVisible(
      visibleNavNames,
      useCallback(
        (visible) => {
          log('usePageVisible', 'visible:', visible, 'changedWidth:', changedRef.current.width, 'drawerState:', drawerStateRef.current)
          if (!visible) return
          // 页面重新可见时，重置抽屉状态机
          // 导航转场可能打断抽屉动画，导致 drawerStateRef 卡在 'Settling'/'Dragging'，
          // 使后续 openDrawer / fixDrawerWidth 永久 defer，侧边栏无法展开
          if (drawerStateRef.current !== 'Idle') {
            log('usePageVisible', 'resetting drawerState from', drawerStateRef.current, 'to Idle')
            drawerStateRef.current = 'Idle'
          }
          // 用户之前请求过打开但尚未成功（仍在排队）→ 页面可见时立即补开，不再丢弃排队
          if (openPendingRef.current) {
            if (forceOpenTimerRef.current) clearTimeout(forceOpenTimerRef.current)
            openPendingRef.current = false
            log('usePageVisible', 'flush openPending, calling doOpen')
            doOpen()
            return
          }
          pendingFixRef.current = false
          if (!changedRef.current.width) {
            log('usePageVisible SKIP', 'changedWidth is 0')
            return
          }
          fixDrawerWidth()
        },
        [doOpen, fixDrawerWidth]
      )
    )

    useImperativeHandle(
      ref,
      () => ({
        openDrawer() {
          log('openDrawer ENTER', 'drawerWidth:', drawerWidth, 'drawerState:', drawerStateRef.current, 'openPending:', openPendingRef.current)
          // ① 兜底：宽度异常（理论不可达，calcDrawerWidth 已有硬下限）时，用窗口宽度重建有效宽度再打开，绝不无限排队
          if (drawerWidth <= 0) {
            const fallbackW = calcDrawerWidth(winW)
            log('openDrawer FALLBACK', 'drawerWidth<=0, rebuild width to:', fallbackW)
            setDrawerWidth(fallbackW)
            drawerStateRef.current = 'Idle'
            requestAnimationFrame(() => {
              log('openDrawer FALLBACK EXEC', 'calling doOpen')
              drawerLayoutRef.current?.openDrawer()
            })
            return
          }
          // ② 动画中排队，并启动强制打开超时：任何排队最多 FORCE_OPEN_TIMEOUT 内必然打开
          if (drawerStateRef.current === 'Settling') {
            openPendingRef.current = true
            log('openDrawer QUEUE', 'reason: Settling, openPending set to true')
            scheduleForceOpen()
            return
          }
          openPendingRef.current = false
          log('openDrawer EXEC', 'calling doOpen')
          doOpen()
        },
        closeDrawer() {
          log('closeDrawer', 'openPending cleared')
          openPendingRef.current = false
          drawerLayoutRef.current?.closeDrawer()
        },
        fixWidth() {
          log('fixWidth (external)')
          fixDrawerWidth()
        },
      }),
      [drawerWidth, doOpen, fixDrawerWidth, calcDrawerWidth, scheduleForceOpen, winW]
    )

    // 原生抽屉状态变化
    const handleDrawerStateChanged = useCallback(
      (event?: { nativeEvent?: { drawerState: number } } | { drawerState: number } | number) => {
        const raw =
          typeof event === 'number'
            ? event
            : (event as any)?.nativeEvent?.drawerState ?? (event as any)?.drawerState
        if (typeof raw !== 'number') {
          log('handleDrawerStateChanged', 'raw is not number:', raw)
          return
        }
        drawerStateRef.current = DRAWER_STATE_MAP[raw] ?? 'Idle'
        log('handleDrawerStateChanged', 'raw:', raw, '-> state:', drawerStateRef.current, 'pendingFix:', pendingFixRef.current, 'openPending:', openPendingRef.current)
        if (drawerStateRef.current === 'Idle') {
          if (pendingFixRef.current) {
            pendingFixRef.current = false
            log('handleDrawerStateChanged', 'flushing pendingFix, calling runFixWidth')
            runFixWidth()
          }
          if (openPendingRef.current) {
            if (forceOpenTimerRef.current) clearTimeout(forceOpenTimerRef.current)
            openPendingRef.current = false
            log('handleDrawerStateChanged', 'flushing openPending, calling doOpen')
            doOpen()
          }
        }
      },
      [doOpen, runFixWidth]
    )

    const handleLayout = useCallback(
      (e: LayoutChangeEvent) => {
        const width = e.nativeEvent.layout.width
        log('handleLayout', 'width:', width, 'changedRef.width:', changedRef.current.width, 'changedRef.changed:', changedRef.current.changed, 'currentW:', w, 'drawerWidth:', drawerWidth)
        // 任何情况下都排除 0 宽污染：首帧 / 转场中 RN 可能上报 width=0
        if (width <= 0 || !Number.isFinite(width)) {
          log('handleLayout SKIP', 'width <= 0 or not finite')
          return
        }
        // 极小宽度视为瞬时布局抖动（导航转场 / 页面切换 / 键盘动画中间态），跳过不写任何状态，
        // 杜绝 1~2px 异常宽度把 drawerWidth 算成 0 的污染路径
        if (width < MIN_LAYOUT_WIDTH) {
          log('handleLayout SKIP', 'width too small:', width)
          return
        }
        if (changedRef.current.changed) {
          log('handleLayout', 'changed=true, setW(100%), reset changed=false')
          setW('100%')
          changedRef.current.changed = false
        } else {
          if (changedRef.current.width === width) {
            log('handleLayout SKIP', 'width unchanged:', width)
            return
          }
          changedRef.current.width = width
          const newDrawerW = calcDrawerWidth(width) // 已保证 ≥1，永不污染成 0
          setDrawerWidth(newDrawerW)
          changedRef.current.changed = true
          // 容器宽度下限保护：width-1 也不允许 ≤0（配合上方极小宽度跳过，正常时恒 ≥19）
          const newW = Math.max(width - 1, MIN_DRAWER_WIDTH)
          setW(newW)
          log('handleLayout EXEC', 'set changedRef.width:', width, 'setDrawerWidth:', newDrawerW, 'setW:', newW, 'changed=true')
        }
      },
      [widthPercentage, widthPercentageMax, calcDrawerWidth, w, drawerWidth]
    )

    log('RENDER', 'w:', w, 'drawerWidth:', drawerWidth, 'winW:', winW, 'changedRef:', { ...changedRef.current }, 'drawerState:', drawerStateRef.current)

    return (
      <View onLayout={handleLayout} style={{ width: w, flex: 1 }}>
        <DrawerLayoutAndroid
          ref={drawerLayoutRef}
          keyboardDismissMode="on-drag"
          drawerWidth={drawerWidth}
          onDrawerStateChanged={handleDrawerStateChanged}
          {...props}
        >
          <View style={{ marginRight: w == '100%' ? 0 : -1, flex: 1 }}>{children}</View>
        </DrawerLayoutAndroid>
      </View>
    )
  }
)

export default DrawerLayoutFixed
