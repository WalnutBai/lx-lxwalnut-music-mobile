import { useWindowDimensions } from '@/utils/windowMetrics'
import { getLandscapePageScale } from '@/utils/pixelRatio'

export default function usePageScale() {
  const { width, height } = useWindowDimensions()
  const k = getLandscapePageScale(width, height)
  const s = (v: number) =>
    Math.floor(v * k) * (global as unknown as { lx: { fontSize: number } }).lx.fontSize
  return { k, s }
}
