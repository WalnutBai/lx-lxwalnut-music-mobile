import { useEffect, useRef, useState } from 'react'
import {
  getPlayStatsList,
  isPlayStatsLoaded,
  loadPlayStats,
} from '@/core/player/playStatsStore'

/**
 * 订阅听歌统计数据
 * 采集器是原地累加内存数组，这里靠 playStatsUpdated 事件 + 浅拷贝触发重渲染
 */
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

    // 挂载时数据已就绪：初始 state 即最新，不再强制刷新（数据未变零更新，固定缓存模式）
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

/** 每分钟更新一次的「当前时间」，用于跨天时自动刷新本月/热力图口径 */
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
