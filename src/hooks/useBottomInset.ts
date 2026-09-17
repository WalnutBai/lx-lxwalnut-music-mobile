import { useState, useEffect } from 'react'
import { Dimensions } from 'react-native'
import { getBottomInsetPx } from '@/utils/nativeModules/utils'

/**
 * 获取底部安全区域高度（dp），适配手势导航（小白条）和三键导航。
 * 导航方式切换 / 横竖屏切换时自动更新。
 */
const useBottomInset = () => {
  const [bottomInset, setBottomInset] = useState(0)

  useEffect(() => {
    let alive = true
    let token = 0
    const update = () => {
      const current = ++token
      void getBottomInsetPx().then((px) => {
        if (!alive || current !== token) return
        const { PixelRatio } = require('react-native')
        setBottomInset(px > 0 ? Math.round(px / PixelRatio.get()) : 0)
      })
    }
    update()
    const subscription = Dimensions.addEventListener('change', update)
    return () => {
      alive = false
      subscription.remove()
    }
  }, [])

  return bottomInset
}

export default useBottomInset
