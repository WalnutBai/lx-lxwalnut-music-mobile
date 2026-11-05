import { useEffect, useRef } from 'react'
import { BackHandler } from 'react-native'

let handlerSeq = 0
let activeCount = 0

export function useBackHandler(handler: () => boolean, name = 'unknown') {
  const handlerRef = useRef(handler)
  const idRef = useRef(0)
  if (!idRef.current) idRef.current = ++handlerSeq

  useEffect(() => {
    handlerRef.current = handler
  }, [handler])

  useEffect(() => {
    const id = idRef.current
    const label = `${name}#${id}`
    const fn = () => {
      const result = handlerRef.current()
      if (__DEV__) {
        console.log(`[BackHandler] ${label} 触发 → 返回=${result} 活跃订阅=${activeCount}`)
      }
      return result
    }
    activeCount++
    BackHandler.addEventListener('hardwareBackPress', fn)
    if (__DEV__) console.log(`[BackHandler] ${label} 注册（活跃 ${activeCount}）`)
    return () => {
      activeCount--
      BackHandler.removeEventListener('hardwareBackPress', fn)
      if (__DEV__) console.log(`[BackHandler] ${label} 注销（活跃 ${activeCount}）`)
    }
  }, [name])
}
