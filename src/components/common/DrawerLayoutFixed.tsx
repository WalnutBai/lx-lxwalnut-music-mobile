import { forwardRef, useCallback, useImperativeHandle, useRef, useState } from 'react'
import {
  DrawerLayoutAndroid,
  type DrawerLayoutAndroidProps,
  View,
  type LayoutChangeEvent,
} from 'react-native'
import { usePageVisible } from '@/store/common/hook'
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

// 抽屉宽度硬下限：任何情况下都不能为 0，否则 DrawerLayoutAndroid 不初始化抽屉视图，openDrawer 变空操作。
const MIN_DRAWER_WIDTH = 1

const TAG = '[DrawerFixed]'

const DrawerLayoutFixed = forwardRef<DrawerLayoutFixedType, Props>(
  ({ visibleNavNames, widthPercentage, widthPercentageMax, children, ...props }, ref) => {
    const drawerLayoutRef = useRef<DrawerLayoutAndroid>(null)
    const [w, setW] = useState<number | `${number}%`>('100%')
    const [drawerWidth, setDrawerWidth] = useState(MIN_DRAWER_WIDTH)
    const changedRef = useRef({ width: 0, changed: false })

    const fixDrawerWidth = useCallback(() => {
      if (!changedRef.current.width) return
      changedRef.current.changed = true
      // 抖动容器宽度 1px，强制 DrawerLayoutAndroid 重新测量并重建抽屉视图，
      // 解决“导航到其它屏幕再返回后 openDrawer 失效（状态恒 Idle）”的问题。
      setW(changedRef.current.width - 1)
    }, [])

    // 修复 DrawerLayoutAndroid 在导航到其他屏幕再返回后无法打开的问题
    usePageVisible(
      visibleNavNames,
      useCallback(
        (visible) => {
          if (!visible || !changedRef.current.width) return
          console.log(`${TAG} 页面重新可见 → 触发抽屉重测`)
          fixDrawerWidth()
        },
        [fixDrawerWidth]
      )
    )

    useImperativeHandle(
      ref,
      () => ({
        openDrawer() {
          const refExists = !!drawerLayoutRef.current
          console.log(
            `${TAG} openDrawer 调用 | drawerWidth=${drawerWidth} ` +
              `drawerPosition=${JSON.stringify(props.drawerPosition)} ` +
              `renderNavIsFn=${typeof props.renderNavigationView === 'function'} refExists=${refExists}`
          )
          if (!refExists) {
            console.log(`${TAG} openDrawer 失败：native ref 为空`)
            return
          }
          if (drawerWidth <= MIN_DRAWER_WIDTH) {
            console.log(`${TAG} openDrawer 警告：drawerWidth=${drawerWidth} 过小，展开后可能看不到`)
          }
          drawerLayoutRef.current?.openDrawer()
        },
        closeDrawer() {
          drawerLayoutRef.current?.closeDrawer()
        },
        fixWidth() {
          fixDrawerWidth()
        },
      }),
      [drawerWidth, props.drawerPosition, props.renderNavigationView]
    )

    const handleLayout = useCallback(
      (e: LayoutChangeEvent) => {
        if (changedRef.current.changed) {
          // 上一轮抖动结束，恢复成 100% 并结束本次重测循环
          setW('100%')
          changedRef.current.changed = false
          return
        }
        const width = e.nativeEvent.layout.width
        if (!width) return
        if (changedRef.current.width == width) return
        changedRef.current.width = width

        // 用实测容器宽度计算抽屉宽度
        const wp = Math.floor(width * widthPercentage)
        const computed = widthPercentageMax && widthPercentageMax > 0 ? Math.min(wp, widthPercentageMax) : wp
        const safeWidth = !Number.isFinite(computed) || computed <= 0 ? MIN_DRAWER_WIDTH : computed
        setDrawerWidth(safeWidth)
        console.log(
          `${TAG} onLayout 实测宽度=${width} widthPercentage=${widthPercentage} max=${
            widthPercentageMax ?? '无'
          } => drawerWidth=${safeWidth}`
        )

        // 强制触发一次 1px 抖动重测，让 DrawerLayoutAndroid 在挂载/返回后正确初始化抽屉
        changedRef.current.changed = true
        setW(width - 1)
      },
      [widthPercentage, widthPercentageMax]
    )

    const handleDrawerSlide = (e: any) => {
      const offset = e?.nativeEvent?.offset
      console.log(`${TAG} onDrawerSlide | offset=${offset} (drawerWidth=${drawerWidth})`)
    }
    const handleDrawerState = (newState: string) => {
      console.log(`${TAG} onDrawerStateChanged | ${newState} (drawerWidth=${drawerWidth})`)
    }

    return (
      <View onLayout={handleLayout} style={{ width: w, flex: 1 }}>
        <DrawerLayoutAndroid
          ref={drawerLayoutRef}
          keyboardDismissMode="on-drag"
          drawerWidth={drawerWidth}
          onDrawerSlide={handleDrawerSlide}
          onDrawerStateChanged={handleDrawerState}
          {...props}
        >
          <View style={{ marginRight: w == '100%' ? 0 : -1, flex: 1 }}>{children}</View>
        </DrawerLayoutAndroid>
      </View>
    )
  }
)

export default DrawerLayoutFixed
