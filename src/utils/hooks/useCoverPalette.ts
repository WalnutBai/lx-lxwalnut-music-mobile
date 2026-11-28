//
//
import { useEffect, useRef, useState } from 'react'
import { analyzeCover, getCachedCoverAnalysis } from './coverAnalysis'

export default function useCoverPalette(picUrl?: string | null): string | undefined {
  const [color, setColor] = useState<string | undefined>(
    () => getCachedCoverAnalysis(picUrl)?.dominantColor
  )
  const reqIdRef = useRef(0)

  useEffect(() => {
    if (!picUrl) {
      setColor(undefined)
      return
    }
    const cached = getCachedCoverAnalysis(picUrl)?.dominantColor
    if (cached) setColor(cached)
    const reqId = ++reqIdRef.current
    void analyzeCover(picUrl).then((result) => {
      if (reqId !== reqIdRef.current) return
      setColor(result?.dominantColor)
    })
  }, [picUrl])

  return color
}
