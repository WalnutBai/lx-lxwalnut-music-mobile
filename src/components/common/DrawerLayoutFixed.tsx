import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState } from 'react'
import {
  DrawerLayoutAndroid,
  type DrawerLayoutAndroidProps,
  View,
  type LayoutChangeEvent,
} from 'react-native'
// import { getWindowSise } from '@/utils/tools'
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

const DrawerLayoutFixed = forwardRef<DrawerLayoutFixedType, Props>(
  ({ visibleNavNames, widthPercentage, widthPercentageMax, children, ...props }, ref) => {
    const drawerLayoutRef = useRef<DrawerLayoutAndroid>(null)
    const [w, setW] = useState<number | `${number}%`>('100%')
    const [drawerWidth, setDrawerWidth] = useState(0)
    const changedRef = useRef({ width: 0, changed: false })
    const fixTimerRef = useRef<NodeJS.Timeout | null>(null)

    const bgPic = useBgPic()
    const dynamicBg = useSettingValue('theme.dynamicBg')
    const sidebarDynamicBg = useSettingValue('theme.sidebarDynamicBg')

    const fixDrawerWidth = useCallback(() => {
      if (!changedRef.current.width) return
      
      // Clear any pending fix
      if (fixTimerRef.current) {
        clearTimeout(fixTimerRef.current)
      }
      
      // Delay the fix to ensure navigation transition is complete
      fixTimerRef.current = setTimeout(() => {
        fixTimerRef.current = null
        if (!changedRef.current.width) return
        changedRef.current.changed = true
        setW(changedRef.current.width - 1)
      }, 100)
    }, [])

    useEffect(() => {
      return () => {
        if (fixTimerRef.current) {
          clearTimeout(fixTimerRef.current)
        }
      }
    }, [])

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
          drawerLayoutRef.current?.openDrawer()
        },
        closeDrawer() {
          drawerLayoutRef.current?.closeDrawer()
        },
        fixWidth() {
          fixDrawerWidth()
        },
      }),
      [fixDrawerWidth]
    )

    const handleLayout = useCallback(
      (e: LayoutChangeEvent) => {
        // console.log('handleLayout', e.nativeEvent.layout.width, changedRef.current.width)
        if (changedRef.current.changed) {
          // setW(e.nativeEvent.layout.width - 1)
          setW('100%')
          changedRef.current.changed = false
        } else {
          const width = e.nativeEvent.layout.width
          if (changedRef.current.width == width) return
          changedRef.current.width = width

          const wp = Math.floor(width * widthPercentage)
          // console.log(wp, widthPercentageMax)
          setDrawerWidth(widthPercentageMax ? Math.min(wp, widthPercentageMax) : wp)

          changedRef.current.changed = true
          setW(width - 1)
        }
      },
      [widthPercentage, widthPercentageMax]
    )

    return (
      <View onLayout={handleLayout} style={{ width: w, flex: 1 }}>
        <DrawerLayoutAndroid
          ref={drawerLayoutRef}
          keyboardDismissMode="on-drag"
          drawerWidth={drawerWidth}
          {...props}
        >
          <View style={{ marginRight: w == '100%' ? 0 : -1, flex: 1 }}>{children}</View>
        </DrawerLayoutAndroid>
      </View>
    )
  }
)

// const styles = createStyle({
//   container: {
//     flex: 1,
//   },
// })

export default DrawerLayoutFixed
