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
    const layoutHeightRef = useRef(0)
    const handleLayout = useCallback(
      ({
        nativeEvent: { layout },
      }: LayoutChangeEvent | { nativeEvent: { layout: { width: number; height: number } } }) => {
        const currentSize = windowSizeTools.getSize()
        /*
          This view fills the content area, whose size is derived FROM windowSizeTools.
          Writing the measured layout back into windowSizeTools therefore closes a loop:
          the container resizes, reports itself, every consumer re-renders, the container
          resizes again by a few pixels, and the whole UI oscillates left/right
          (measured: 1124x813 <-> 1128x817, ~21 times per 5s). Only seed the size when
          windowSizeTools has none yet; afterwards it is owned by init()/Dimensions.
        */
        if (!currentSize.width || !currentSize.height) {
          windowSizeTools.setWindowSize(layout.width, layout.height)
        }

        const layoutChanged = Math.abs(layout.height - layoutHeightRef.current) >= 1
        if (!dimensionsChangedRef.current && !layoutChanged) return
        layoutHeightRef.current = layout.height

        void getWindowSize().then((size) => {
          dimensionsChangedRef.current = false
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
      const subscription = Dimensions.addEventListener('change', () => {
        dimensionsChangedRef.current = true
        // 投屏到车机外接屏时，screen 是手机物理屏(恒竖)，window 才是 APP
        // 实际所在的横屏窗口。以 window 为准，否则方向切换被漏掉。
        const win = Dimensions.get('window')
        const screen = Dimensions.get('screen')
        const target = win.width && win.height ? win : screen
        const current = windowSizeTools.getSize()
        if (!target.width || !target.height || !current.width || !current.height) return
        const wasHorizontal = current.width / current.height > HORIZONTAL_RATIO
        const nowHorizontal = target.width / target.height > HORIZONTAL_RATIO
        if (wasHorizontal === nowHorizontal) return
        windowSizeTools.setWindowSize(target.width, target.height)
      })

      const handleSettingUpdate = (keys: Array<keyof LX.AppSetting>) => {
        const affectsStatusbarHeight =
          keys.includes('common.alwaysKeepStatusbarHeight') || keys.includes('common.hideStatusBar')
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
