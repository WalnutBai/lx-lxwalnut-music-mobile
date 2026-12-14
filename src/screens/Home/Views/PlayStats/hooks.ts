import { useEffect, useRef, useState } from 'react'
import {
  getPlayStatsList,
  isPlayStatsLoaded,
  loadPlayStats,
} from '@/core/player/playStatsStore'

export const usePlayStats = () => {
  const [list, setList] = useState<LX.Player.PlayStatsItem[]>(() =>
    isPlayStatsLoaded() ? getPlayStatsList().slice() : []
  )
  const [loading, setLoading] = useState(!isPlayStatsLoaded())
  const mountedRef = useRef(true)

  useEffect(() => {
    mountedRef.current = true
    const refresh = () => {
      if (!mountedRef.current) return
      setList(getPlayStatsList().slice())
    }

    const wasLoaded = isPlayStatsLoaded()
    void loadPlayStats().then(() => {
      if (!mountedRef.current) return
      setLoading(false)
      if (!wasLoaded) refresh()
    })

    global.app_event.on('playStatsUpdated', refresh)
    return () => {
      mountedRef.current = false
      global.app_event.off('playStatsUpdated', refresh)
    }
  }, [])

  return { list, loading }
}

export const useNowTick = (intervalMs = 60_000) => {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const timer = setInterval(() => {
      setNow(Date.now())
    }, intervalMs)
    return () => {
      clearInterval(timer)
    }
  }, [intervalMs])
  return now
}
