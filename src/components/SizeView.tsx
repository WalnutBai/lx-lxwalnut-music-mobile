import { memo, useCallback, useRef, useEffect } from 'react'
import { type LayoutChangeEvent, StyleSheet, View, StatusBar, Dimensions } from 'react-native'
import commonState from '@/store/common/state'
import { setStatusbarHeight } from '@/core/common'
import { windowSizeTools, HORIZONTAL_RATIO } from '@/utils/windowSizeTools'

const getStatusbarHeight = () => StatusBar.currentHeight ?? 0

export default memo(
  () => {
    const currentHeightRef = useRef(commonState.statusbarHeight)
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

        dimensionsChangedRef.current = false
        const height = getStatusbarHeight()

        if (currentHeightRef.current != height) {
          currentHeightRef.current = height
          setStatusbarHeight(height)
        }
      },
      []
    )
    useEffect(() => {
      const subscription = Dimensions.addEventListener('change', () => {
        dimensionsChangedRef.current = true
        const screen = Dimensions.get('screen')
        const current = windowSizeTools.getSize()
        if (!screen.width || !screen.height || !current.width || !current.height) return
        const wasHorizontal = current.width / current.height > HORIZONTAL_RATIO
        const nowHorizontal = screen.width / screen.height > HORIZONTAL_RATIO
        if (wasHorizontal === nowHorizontal) return
        windowSizeTools.setWindowSize(screen.width, screen.height)
      })

      return () => {
        subscription.remove()
      }
    }, [])
    return <View style={StyleSheet.absoluteFill} onLayout={handleLayout} />
  },
  () => true
)
