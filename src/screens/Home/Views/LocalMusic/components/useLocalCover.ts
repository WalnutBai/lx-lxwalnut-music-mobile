import { useCallback, useEffect, useRef, useState } from 'react'
import { readPic } from '@/utils/localMediaMetadata'

export const useLocalCover = (
  path: string | undefined,
  storedPicUrl: string | undefined
) => {
  const [pic, setPic] = useState(storedPicUrl ?? '')
  const triedFresh = useRef(false)

  const refresh = useCallback(() => {
    if (!path || triedFresh.current) return
    triedFresh.current = true
    readPic(path)
      .then((p) => {
        if (p) setPic(p)
      })
      .catch(() => {})
  }, [path])

  useEffect(() => {
    if (!storedPicUrl && path) refresh()
  }, [storedPicUrl, path, refresh])

  return { pic, refresh }
}
