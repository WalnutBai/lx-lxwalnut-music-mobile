import { memo, useCallback, useRef, useEffect } from 'react'
import { type LayoutChangeEvent, StyleSheet, View, StatusBar, Dimensions } from 'react-native'
import commonState from '@/store/common/state'
import settingState from '@/store/setting/state'
import { setStatusbarHeight } from '@/core/common'
import { windowSizeTools, getWindowSize } from '@/utils/windowSizeTools'

/**
 * 顶部是否需要始终保留状态栏高度。
 * - 「始终保留状态栏高度」开启：用户显式要求保留；
 * - 「隐藏状态栏」开启时也必须保留：系统状态栏虽然看不见了，但它原来占据的那块屏幕顶部区域
 *   依然不能被内容挤占 —— 内容一挤进去，标题/文本就顶到屏幕最上层、整个头部被压变形。
 *   这正是「隐藏状态栏后再次打开 App」时把这块区域让出来又收回去的根源。
 * ⚠️ 判定必须与 core/init/index.ts 里的首帧取值保持一致（两处要同步改）。
 */
const shouldKeepStatusbarHeight = () =>
  settingState.setting['common.alwaysKeepStatusbarHeight'] ||
  settingState.setting['common.hideStatusBar']

const getStatusbarHeight = (winHeight: number, layoutHeight: number) => {
  const height =
    !shouldKeepStatusbarHeight() &&
    parseFloat(winHeight.toFixed(2)) >= parseFloat(layoutHeight.toFixed(2))
      ? 0
      : (StatusBar.currentHeight ?? 0)

  return height
}

export default memo(
  () => {
    const currentHeightRef = useRef(commonState.statusbarHeight)
    const sizeRef = useRef([0, 0])
    const dimensionsChangedRef = useRef(true)
    const handleLayout = useCallback(
      ({
        nativeEvent: { layout },
      }: LayoutChangeEvent | { nativeEvent: { layout: { width: number; height: number } } }) => {
        const currentSize = windowSizeTools.getSize()
        const sizeChanged =
          Math.round(currentSize.width) !== Math.round(layout.width) ||
          Math.round(currentSize.height) !== Math.round(layout.height)
        /*
          ⚠️ 两个门控含义不同，必须分开判断：
          - dimensionsChangedRef：Dimensions 变更后需要重算一次状态栏高度（由 change 事件置位）；
          - sizeChanged：布局尺寸本身变了（横竖屏切换）→ 必须同步 windowSizeTools。
          旋转时 onLayout 往往早于 Dimensions 的 change 事件到达，若只看 dimensionsChangedRef，
          这一次布局会被整个跳过；而尺寸稳定后不会再有新的 onLayout，
          windowSizeTools 就永远停在旧方向 —— 表现为横屏后渐变蒙版宽度、列表列数还是竖屏的，
          以及「一半渐变、一半露出未被压住的模糊原图」这种割裂画面。
        */
        if (!dimensionsChangedRef.current && !sizeChanged) return
        void getWindowSize().then((size) => {
          dimensionsChangedRef.current = false
          // console.log(layout, size)
          sizeRef.current = [size.height, layout.height]
          const height = getStatusbarHeight(size.height, layout.height)

          if (currentHeightRef.current != height) {
            currentHeightRef.current = height
            setStatusbarHeight(height)
          }
          // console.log(layout, size)
          if (sizeChanged) {
            // ── [取证] 冷启动唯一会改写全局窗口宽度的写入点（抽屉宽度随之重算），取证完毕后删除 ──
            console.log(
              `[SizeView][setWindowSize] windowSizeTools ${currentSize.width}x${currentSize.height} => ${layout.width}x${layout.height}`
            )
            windowSizeTools.setWindowSize(layout.width, layout.height)
          }
        })
      },
      []
    )
    useEffect(() => {
      // let timeout: NodeJS.Timeout | null = null
      const subscription = Dimensions.addEventListener('change', () => {
        dimensionsChangedRef.current = true
        // if (timeout) clearTimeout(timeout)
        // timeout = setTimeout(() => {
        //   timeout = null
        //   viewRef.current?.measureInWindow((x, y, width, height) => {
        //     handleLayout({ nativeEvent: { layout: { width, height } } })
        //   })
        // }, 100)
      })

      const handleSettingUpdate = (keys: Array<keyof LX.AppSetting>) => {
        // 这两个开关都会改变 getStatusbarHeight 的结果，必须一起响应：
        // 否则在设置里切换「隐藏状态栏」之后不会即时重算，要等下次旋转 / 尺寸变化才被纠正。
        const affectsStatusbarHeight =
          keys.includes('common.alwaysKeepStatusbarHeight') ||
          keys.includes('common.hideStatusBar')
        if (!affectsStatusbarHeight || !sizeRef.current[1]) return
        const height = getStatusbarHeight(sizeRef.current[0], sizeRef.current[1])

        if (currentHeightRef.current != height) {
          currentHeightRef.current = height
          setStatusbarHeight(height)
        }
      }
      global.state_event.on('configUpdated', handleSettingUpdate)

      return () => {
        subscription.remove()
        global.state_event.off('configUpdated', handleSettingUpdate)
      }
    }, [])
    return <View style={StyleSheet.absoluteFill} onLayout={handleLayout} />
  },
  () => true
)
