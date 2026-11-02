import { memo, useCallback, useRef, useEffect } from 'react'
import { type LayoutChangeEvent, StyleSheet, View, StatusBar, Dimensions } from 'react-native'
import commonState from '@/store/common/state'
import settingState from '@/store/setting/state'
import { setStatusbarHeight } from '@/core/common'
import { windowSizeTools, getWindowSize, HORIZONTAL_RATIO } from '@/utils/windowSizeTools'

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
        if (!dimensionsChangedRef.current && !sizeChanged) return
        if (sizeChanged) {
          console.log(
            `[SizeView][setWindowSize] windowSizeTools ${currentSize.width}x${currentSize.height} => ${layout.width}x${layout.height}`
          )
          windowSizeTools.setWindowSize(layout.width, layout.height)
        }
        void getWindowSize().then((size) => {
          dimensionsChangedRef.current = false
          // console.log(layout, size)
          sizeRef.current = [size.height, layout.height]
          const height = getStatusbarHeight(size.height, layout.height)

          if (currentHeightRef.current != height) {
            currentHeightRef.current = height
            setStatusbarHeight(height)
          }
        })
      },
      []
    )
    useEffect(() => {
      // let timeout: NodeJS.Timeout | null = null
      const subscription = Dimensions.addEventListener('change', () => {
        dimensionsChangedRef.current = true
        const screen = Dimensions.get('screen')
        const current = windowSizeTools.getSize()
        if (!screen.width || !screen.height || !current.width || !current.height) return
        const wasHorizontal = current.width / current.height > HORIZONTAL_RATIO
        const nowHorizontal = screen.width / screen.height > HORIZONTAL_RATIO
        if (wasHorizontal === nowHorizontal) return
        windowSizeTools.setWindowSize(screen.width, screen.height)
        // if (timeout) clearTimeout(timeout)
        // timeout = setTimeout(() => {
        //   timeout = null
        //   viewRef.current?.measureInWindow((x, y, width, height) => {
        //     handleLayout({ nativeEvent: { layout: { width, height } } })
        //   })
        // }, 100)
      })

      const handleSettingUpdate = (keys: Array<keyof LX.AppSetting>) => {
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
