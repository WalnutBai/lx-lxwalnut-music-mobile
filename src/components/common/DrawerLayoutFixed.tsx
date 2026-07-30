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

    // —— 抽屉状态机 & 打开请求排队（报告 Phase 2 加固，尝试性）——
    // drawerStateRef 跟踪原生抽屉 Idle / Dragging / Settling，避免打开命令与关闭动画 / 宽度修复打架。
    // 不使用「已开」布尔锁：原生关闭回调（onDrawerClose）在部分 RN 版本行为不一致，
    // 一旦不触发会导致布尔锁永久为 true、侧边栏永远打不开。状态完全由 onDrawerStateChanged 驱动。
    const drawerStateRef = useRef<DrawerState>('Idle')
    // 抽屉打开 / 动画中不立即重排，避免打断打开动画；记录待执行，回到 Idle 后补做
    const pendingFixRef = useRef(false)
    // 抽屉宽度未就绪（理论兜底）或正在动画时，把打开请求排队，待就绪 / 动画结束再执行
    const openPendingRef = useRef(false)

    const bgPic = useBgPic()
    const dynamicBg = useSettingValue('theme.dynamicBg')
    const sidebarDynamicBg = useSettingValue('theme.sidebarDynamicBg')

    // 实际执行宽度修复（100ms 延迟，避开导航转场）
    const runFixWidth = useCallback(() => {
      if (!changedRef.current.width) return
      if (fixTimerRef.current) clearTimeout(fixTimerRef.current)
      fixTimerRef.current = setTimeout(() => {
        fixTimerRef.current = null
        if (!changedRef.current.width) return
        changedRef.current.changed = true
        setW(changedRef.current.width - 1)
        // 重算抽屉宽度，避免动态背景切换 / 转场后抽屉宽度停留在陈旧值（含 0）
        setDrawerWidth(calcDrawerWidth(changedRef.current.width))
      }, 100)
    }, [calcDrawerWidth])

    const fixDrawerWidth = useCallback(() => {
      // 抽屉正在显示 / 动画中时不立即重排，避免打断打开动画；记录待执行，回到 Idle 后补做
      if (drawerStateRef.current !== 'Idle') {
        pendingFixRef.current = true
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
      drawerLayoutRef.current?.openDrawer()
    }, [])

    useEffect(() => {
      if (!winW) return
      let newW = calcDrawerWidth(winW)
      if (newW <= 0) newW = winW
      setDrawerWidth(newW)
      if (openPendingRef.current && newW > 0) {
        openPendingRef.current = false
        if (drawerStateRef.current !== 'Settling') doOpen()
      }
    }, [winW, calcDrawerWidth, doOpen])

    // drawerWidth 变有效时 flush openPendingRef（防止因首帧 0 宽 / 中间态 Settling 死锁）
    useEffect(() => {
      if (drawerWidth > 0 && openPendingRef.current && drawerStateRef.current !== 'Settling') {
        openPendingRef.current = false
        doOpen()
      }
    }, [drawerWidth, doOpen])

    useEffect(() => {
      fixDrawerWidth()
    }, [bgPic, dynamicBg, sidebarDynamicBg, fixDrawerWidth])

    usePageVisible(
      visibleNavNames,
      useCallback(
        (visible) => {
          if (!visible || !changedRef.current.width) return
          fixDrawerWidth()
        },
        [fixDrawerWidth]
      )
    )

    useImperativeHandle(
      ref,
      () => ({
        openDrawer() {
          // drawerWidth 未就绪（理论兜底，正常不会触发）或正在动画时排队，避免并发打开竞争；
          // 不检查「已开」布尔——原生关闭回调不可靠时该布尔会永久为 true 导致永远打不开
          if (drawerWidth <= 0 || drawerStateRef.current === 'Settling') {
            openPendingRef.current = true
            return
          }
          // 已经打开（drawerStateRef 为 Idle 且原生已开）再点 openDrawer：原生自身幂等，无害
          openPendingRef.current = false
          doOpen()
        },
        closeDrawer() {
          openPendingRef.current = false
          drawerLayoutRef.current?.closeDrawer()
        },
        fixWidth() {
          fixDrawerWidth()
        },
      }),
      [drawerWidth, doOpen, fixDrawerWidth]
    )

    // 原生抽屉状态变化（防御性读取：RN 不同版本回调参数结构不一致，可能无 nativeEvent）。
    // 回到 Idle（打开或关闭完成）时补做排队的宽度修复 / 打开请求。
    const handleDrawerStateChanged = useCallback(
      (event?: { nativeEvent?: { drawerState: number } } | { drawerState: number } | number) => {
        const raw =
          typeof event === 'number'
            ? event
            : (event as any)?.nativeEvent?.drawerState ?? (event as any)?.drawerState
        if (typeof raw !== 'number') return
        drawerStateRef.current = DRAWER_STATE_MAP[raw] ?? 'Idle'
        if (drawerStateRef.current === 'Idle') {
          if (pendingFixRef.current) {
            pendingFixRef.current = false
            runFixWidth()
          }
          if (openPendingRef.current) {
            openPendingRef.current = false
            doOpen()
          }
        }
      },
      [doOpen, runFixWidth]
    )

    const handleLayout = useCallback(
      (e: LayoutChangeEvent) => {
        if (changedRef.current.changed) {
          setW('100%')
          changedRef.current.changed = false
        } else {
          const width = e.nativeEvent.layout.width
          // 排除 0 宽污染：首帧 / 转场中 RN 可能上报 width=0，不能据此计算，否则 drawerWidth 会被永久置 0
          if (width <= 0) return
          if (changedRef.current.width === width) return
          changedRef.current.width = width

          setDrawerWidth(calcDrawerWidth(width))

          changedRef.current.changed = true
          setW(width - 1)
        }
      },
      [widthPercentage, widthPercentageMax, calcDrawerWidth]
    )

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
