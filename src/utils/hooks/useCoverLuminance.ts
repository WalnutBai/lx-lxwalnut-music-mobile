//
//
//
import { useEffect, useRef, useState } from 'react'
import { analyzeCover, getCachedCoverAnalysis } from './coverAnalysis'

export default function useCoverLuminance(
  picUrl?: string | null,
  force?: boolean
): string | undefined {
  const inverted = force === true
  const [iconColor, setIconColor] = useState<string | undefined>(
    () => getCachedCoverAnalysis(picUrl)?.iconColor
  )
  const reqIdRef = useRef(0)

  useEffect(() => {
    if (!inverted || !picUrl) {
      setIconColor(undefined)
      return
    }
    setIconColor(undefined)
    const reqId = ++reqIdRef.current
    void analyzeCover(picUrl).then((result) => {
      if (reqId !== reqIdRef.current) return
      setIconColor(result?.iconColor)
    })
  }, [picUrl, inverted])

  return inverted ? iconColor : undefined
}
