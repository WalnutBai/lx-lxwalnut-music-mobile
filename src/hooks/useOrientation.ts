import { useWindowDimensions } from '@/utils/windowMetrics'

type Orientation = 'vertical' | 'horizontal'

export default function useOrientation(): Orientation {
  const { width, height } = useWindowDimensions()
  return width < height ? 'vertical' : 'horizontal'
}
