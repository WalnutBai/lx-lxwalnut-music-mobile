import { useEffect, useState } from 'react'

export const useStatsQuery = <T>(query: () => Promise<T>, getRevision?: () => string | number) => {
  const [result, setResult] = useState<{ query: typeof query; value?: T; error?: unknown }>()
  useEffect(() => {
    let mounted = true
    let generation = 0
    let lastRevision: string | number | undefined
    const refresh = () => {
      const revision = getRevision?.()
      if (revision !== undefined && revision === lastRevision) return
      lastRevision = revision
      const id = ++generation
      void query().then(value => {
        if (mounted && generation === id) setResult({ query, value })
      }, error => {
        if (mounted && generation === id) {
          lastRevision = undefined
          setResult({ query, error })
        }
      })
    }
    global.app_event.on('playStatsUpdated', refresh)
    refresh()
    return () => {
      mounted = false
      global.app_event.off('playStatsUpdated', refresh)
    }
  }, [query, getRevision])
  return result?.query === query ? result : undefined
}

export const useNowTick = (intervalMs = 60_000) => {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), intervalMs)
    return () => clearInterval(timer)
  }, [intervalMs])
  return now
}
