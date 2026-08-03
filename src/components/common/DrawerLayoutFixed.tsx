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

// 统一日志前缀，方便 adb logcat 过滤：adb logcat | grep "[Drawer]"
const log = (tag: string, ...args: any[]) => {
  console.log(`[Drawer] ${tag} |`, ...args)
}

const DrawerLayoutFixed = forwardRef<DrawerLayoutFixedType, Props>(
  ({ visibleNavNames, widthPercentage, widthPercentageMax, children, ...props }, ref) => {
    const { width: winW } = useWindowDimensions()
    const drawerLayoutRef = useRef<DrawerLayoutAndroid>(null)

    // 统一计算抽屉宽度：一处定义，handleLayout / fixDrawerWidth / 窗口变化 三处调用，避免分散漏改
    const calcDrawerWidth = useCallback(
      (containerWidth: number) => {
        if (!containerWidth || containerWidth <= 0) return 0
        const wp = Math.floor(containerWidth * widthPercentage)
        return widthPercentageMax ? Math.min(wp, widthPercentageMax) : wp
      },
      [widthPercentage, widthPercentageMax]
    )

    const [w, setW] = useState<number | `${number}%`>('100%')
    // 用窗口真实宽度初始化抽屉宽度，杜绝首帧 0 宽导致 drawerWidth 永久为 0 的卡死窗口
    const [drawerWidth, setDrawerWidth] = useState(() => calcDrawerWidth(winW))
    const changedRef = useRef({ width: 0, changed: false })
    const fixTimerRef = useRef<NodeJS.Timeout | null>(null)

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
        const newW = changedRef.current.width - 1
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
      }
    }, [])

    // 窗口尺寸变化（旋转 / 分屏 / 多窗口）实时重算抽屉宽度，避免宽度陈旧
    const doOpen = useCallback(() => {
      log('doOpen', 'calling drawerLayoutRef.current?.openDrawer()')
      drawerLayoutRef.current?.openDrawer()
    }, [])

    useEffect(() => {
      log('useEffect[winW]', 'winW:', winW, 'openPending:', openPendingRef.current, 'drawerState:', drawerStateRef.current)
      if (!winW) return
      let newW = calcDrawerWidth(winW)
      if (newW <= 0) newW = winW
      setDrawerWidth(newW)
      log('useEffect[winW]', 'setDrawerWidth:', newW)
      if (openPendingRef.current && newW > 0) {
        openPendingRef.current = false
        if (drawerStateRef.current !== 'Settling') {
          log('useEffect[winW]', 'flushing openPending, calling doOpen')
          doOpen()
        }
      }
    }, [winW, calcDrawerWidth, doOpen])

    // drawerWidth 变有效时 flush openPendingRef（防止因首帧 0 宽 / 中间态 Settling 死锁）
    useEffect(() => {
      log('useEffect[drawerWidth]', 'drawerWidth:', drawerWidth, 'openPending:', openPendingRef.current, 'drawerState:', drawerStateRef.current)
      if (drawerWidth > 0 && openPendingRef.current && drawerStateRef.current !== 'Settling') {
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
          openPendingRef.current = false
          pendingFixRef.current = false
          if (!changedRef.current.width) {
            log('usePageVisible SKIP', 'changedWidth is 0')
            return
          }
          fixDrawerWidth()
        },
        [fixDrawerWidth]
      )
    )

    useImperativeHandle(
      ref,
      () => ({
        openDrawer() {
          log('openDrawer ENTER', 'drawerWidth:', drawerWidth, 'drawerState:', drawerStateRef.current, 'openPending:', openPendingRef.current)
          // drawerWidth 未就绪（理论兜底，正常不会触发）或正在动画时排队，避免并发打开竞争；
          if (drawerWidth <= 0 || drawerStateRef.current === 'Settling') {
            openPendingRef.current = true
            log('openDrawer QUEUE', 'reason:', drawerWidth <= 0 ? 'drawerWidth<=0' : 'Settling', 'openPending set to true')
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
      [drawerWidth, doOpen, fixDrawerWidth]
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
        if (width <= 0) {
          log('handleLayout SKIP', 'width <= 0')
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
          const newDrawerW = calcDrawerWidth(width)
          setDrawerWidth(newDrawerW)
          changedRef.current.changed = true
          const newW = width - 1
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
