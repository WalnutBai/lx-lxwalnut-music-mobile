import { useEffect, useRef } from 'react'
import { BackHandler } from 'react-native'

/**
 * 全局返回键 hook（Android `hardwareBackPress`）。
 *
 * ⚠️ RN 的 `hardwareBackPress` 是**多订阅倒序调用**：后注册的先执行，
 * 谁先返回 `true` 谁就消费掉这次返回。所以"返回没反应 / 返回跳错页"只有三种可能：
 *   ① 本 hook 的订阅被移除了（组件重挂 / 卸载时没恢复）；
 *   ② 前面有个 handler 一直返回 `true`，把它吃掉了；
 *   ③ 它被调用了，但自己返回了 `false`。
 *
 * 2026-11-03 为此加日志：每次触发打印 **编号 + 名字 + 返回值 + 活跃订阅数**。
 * 名字一定要传（`useBackHandler(fn, 'Main')`），否则日志里只有编号，看不出是谁拦的。
 */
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
