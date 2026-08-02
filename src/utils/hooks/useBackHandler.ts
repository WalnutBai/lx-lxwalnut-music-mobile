import { useEffect, useRef } from 'react'
import { BackHandler } from 'react-native'

let debugId = 0

export function useBackHandler(handler: () => boolean) {
  const handlerRef = useRef(handler)
  useEffect(() => {
    handlerRef.current = handler
  }, [handler])

  useEffect(() => {
    const id = ++debugId
    const fn = () => {
      console.log(`[useBackHandler#${id}] onBackPress fired`)
      return handlerRef.current()
    }
    console.log(`[useBackHandler#${id}] 注册 BackHandler`)
    BackHandler.addEventListener('hardwareBackPress', fn)
    return () => {
      console.log(`[useBackHandler#${id}] 卸载 BackHandler`)
      BackHandler.removeEventListener('hardwareBackPress', fn)
    }
  }, [])
}
