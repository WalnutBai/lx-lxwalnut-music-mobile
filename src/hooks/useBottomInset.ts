import { useState, useEffect } from 'react'
import { AppState, Dimensions, PixelRatio } from 'react-native'
import { getBottomInsetPx, onBottomInsetChange } from '@/utils/nativeModules/utils'

/** 物理像素 → dp（RN 样式单位）。系统上报的值随机型变化，这里只做单位换算，不写死任何高度。 */
const toDp = (px: number) => (px > 0 ? Math.round(px / PixelRatio.get()) : 0)

/** 启动瞬间窗口可能还没挂载完（原生读到 0），补几次取样自愈 */
const STARTUP_RETRY_DELAYS = [120, 400, 900]

/**
 * 底部安全区域高度（dp），适配手势导航（小白条）与三键导航。
 *
 * ⚠️ 高度始终由系统实时上报（原生按当前窗口 insets 解析），因此各机型自动适配，没有写死数值。
 * 唯一例外（2026-09-20）：用户在系统设置里关闭手势提示条时，insets 恒为 0，
 * 原生侧会依次用「本机历史实测值（持久化缓存）」「16dp 手势条约值」兜底，见 UtilsModule.resolveBottomInsetPx。
 * 以下时机都会重新取样，避免出现「启动时算不出、之后一直停在 0」导致底部播放条贴到屏幕：
 *   1) 挂载时立即取一次，并在启动阶段补几次重试；
 *   2) 原生上报的底部安全区域变化（隐藏小白条开关、视频全屏、导航方式切换）；
 *   3) 尺寸变化（横竖屏切换）；
 *   4) 应用回到前台。
 */
const useBottomInset = () => {
  const [bottomInset, setBottomInset] = useState(0)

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
        .catch(() => {
          // 取不到时保持上一次的值，等下一次时机再刷新
        })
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

  return bottomInset
}

export default useBottomInset
