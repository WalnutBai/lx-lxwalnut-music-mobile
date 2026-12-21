import { useEffect, useState } from 'react'
import { Dimensions, PixelRatio } from 'react-native'
import { useWindowDimensions, useWindowScreen } from '@/utils/windowMetrics'
import { getCutoutLeftPx } from '@/utils/nativeModules/utils'

export default function useCutoutLeft(): number {
  const windowSize = useWindowDimensions()
  const screen = useWindowScreen()
  const predicted = Math.max(0, Math.round(screen.width - windowSize.width))
  const [cutoutLeftDp, setCutoutLeftDp] = useState(predicted)

  useEffect(() => {
    let active = true
    const update = () => {
      const actual = Dimensions.get('window')
      if (
        Math.abs(actual.width - windowSize.width) > 1 ||
        Math.abs(actual.height - windowSize.height) > 1
      ) {
        return
      }
      void getCutoutLeftPx().then((px: number) => {
        if (!active) return
        const next = px > 0 ? Math.round(px / PixelRatio.get()) : 0
        setCutoutLeftDp((prev) => (prev === next ? prev : next))
      })
    }
    update()
    const sub = Dimensions.addEventListener('change', update)
    return () => {
      active = false
      sub.remove()
    }
  }, [windowSize.width, windowSize.height])

  return windowSize.width < windowSize.height ? 0 : cutoutLeftDp || predicted
}
