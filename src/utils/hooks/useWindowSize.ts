import { useMemo } from 'react'
import { useWindowDimensions } from 'react-native'

export default () => {
  const { width, height } = useWindowDimensions()
  return useMemo(() => ({ width, height }), [width, height])
}
