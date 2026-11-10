import { useState, useEffect } from 'react'
import { AppState, Dimensions, PixelRatio } from 'react-native'
import { getBottomInsetPx, onBottomInsetChange } from '@/utils/nativeModules/utils'
import { useSettingValue } from '@/store/setting/hook'

const toDp = (px: number) => (px > 0 ? Math.round(px / PixelRatio.get()) : 0)

const STARTUP_RETRY_DELAYS = [120, 400, 900]

const useBottomInset = () => {
  const [bottomInset, setBottomInset] = useState(0)
  const manualInset = useSettingValue('common.bottomInsetHeight')

  useEffect(() => {
    let alive = true
    let token = 0
    const update = () => {
      const current = ++token
      void getBottomInsetPx()
        .then((px) => {
          if (!alive || current !== token) return
          setBottomInset(toDp(px))
        })
        .catch(() => {})
    }
    update()

    const retryTimers = STARTUP_RETRY_DELAYS.map((delay) => setTimeout(update, delay))
    const offInsetChange = onBottomInsetChange((px) => {
      if (!alive) return
      token++
      setBottomInset(toDp(px))
    })
    const dimensionSubscription = Dimensions.addEventListener('change', update)
    const appStateSubscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') update()
    })

    return () => {
      alive = false
      retryTimers.forEach(clearTimeout)
      offInsetChange()
      dimensionSubscription.remove()
      appStateSubscription.remove()
    }
  }, [])

  return Math.max(bottomInset, manualInset > 0 ? manualInset : 0)
}

export default useBottomInset
