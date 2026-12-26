import { playStatsMonthRevision, readPlayStatsMonth, statsMonth, retentionStart } from './playStatsStore'

type Item = LX.Player.PlayStatsItem

// Consumers retain their own derived results, not a second global history store.
export const createMonthProjection = <T>(project: (items: Item[]) => T) => {
  const cache = new Map<string, { revision: number; value: Promise<T> }>()
  return async (month: string) => {
    const oldest = statsMonth(retentionStart())
    for (const key of cache.keys()) if (key < oldest) cache.delete(key)
    const revision = playStatsMonthRevision(month)
    const previous = cache.get(month)
    if (previous?.revision === revision) return previous.value
    const value = readPlayStatsMonth(month).then(project)
    cache.set(month, { revision, value })
    void value.catch(() => {
      if (cache.get(month)?.value === value) cache.delete(month)
    })
    return value
  }
}
