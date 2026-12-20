import { useMemo } from 'react'
import { useWindowDimensions } from '@/utils/windowMetrics'

export default () => {
  const { width, height } = useWindowDimensions()
  return useMemo(() => ({ width, height }), [width, height])
}
