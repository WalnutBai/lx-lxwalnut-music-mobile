import { useEffect, useRef } from 'react'
import { BackHandler } from 'react-native'


export function useBackHandler(handler: () => boolean) {
  const handlerRef = useRef(handler)
  useEffect(() => {
    handlerRef.current = handler
  }, [handler])

  useEffect(() => {
    const fn = () => handlerRef.current()
    BackHandler.addEventListener('hardwareBackPress', fn)
    return () => {
      BackHandler.removeEventListener('hardwareBackPress', fn)
    }
  }, [])
}
