import hotSearchState, { type Source, type HotSearchModule } from '@/store/hotSearch/state'
import hotSearchActions from '@/store/hotSearch/action'
import musicSdk from '@/utils/musicSdk'
import { getData, saveData } from '@/plugins/storage'
import { storageDataPrefix } from '@/config/constant'

const SHOW_SIZE = 18
const POOL_MIN = 40
const POOL_TTL_MS = 6 * 60 * 60 * 1000

interface PoolSnapshot {
  savedAt: number
  words: string[]
}

interface LoadedPool {
  words: string[]
  stale: boolean
}

const loadPool = async (): Promise<LoadedPool> => {
  const saved = await getData<PoolSnapshot>(storageDataPrefix.hotSearchPool)
  if (!saved || !Array.isArray(saved.words)) return { words: [], stale: true }
  const words = normalize(saved.words).slice(0, ALL_POOL_LIMIT)
  const savedAt = typeof saved.savedAt === 'number' ? saved.savedAt : 0
  return { words, stale: !savedAt || Date.now() - savedAt > POOL_TTL_MS }
}

const savePool = (words: string[]) => {
  const snapshot: PoolSnapshot = { savedAt: Date.now(), words: words.slice(0, ALL_POOL_LIMIT) }
  return saveData(storageDataPrefix.hotSearchPool, snapshot)
}

const shuffleTake = (words: string[]): string[] => {
  const copy = words.slice()
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    const tmp = copy[i]
    copy[i] = copy[j]
    copy[j] = tmp
  }
  return copy.slice(0, SHOW_SIZE)
}

let poolQueue: Promise<void> = Promise.resolve()

const normalize = (list: string[]) => [...new Set(list.map((item) => item.trim()).filter(Boolean))]

const fetchSource = async (source: LX.OnlineSource): Promise<string[]> => {
  const hotSearch = (musicSdk[source] as { hotSearch?: HotSearchModule } | undefined)?.hotSearch
  if (!hotSearch) return []
  try {
    const result = await hotSearch.getList()
    return normalize(result.list)
  } catch {
    return []
  }
}

const ALL_POOL_SOURCE_ORDER: LX.OnlineSource[] = ['tx', 'wy', 'kg', 'kw', 'mg']
const ALL_POOL_LIMIT = 400

const mergePoolRoundRobin = (lists: string[][]): string[] => {
  const seen = new Set<string>()
  const merged: string[] = []
  let index = 0
  while (merged.length < ALL_POOL_LIMIT) {
    let added = false
    for (const list of lists) {
      if (index >= list.length) continue
      const word = list[index]
      if (word && !seen.has(word)) {
        seen.add(word)
        merged.push(word)
        added = true
        if (merged.length >= ALL_POOL_LIMIT) break
      }
    }
    if (!added) break
    index++
  }
  return merged
}

const fetchPool = async (source: Source): Promise<string[]> => {
  if (source !== 'all') return fetchSource(source)

  const registered = hotSearchState.sources.filter(
    (item): item is LX.OnlineSource => item !== 'all'
  )
  const sources = ALL_POOL_SOURCE_ORDER.filter((item) => registered.includes(item))
  const lists = await Promise.all(sources.map(fetchSource))
  return mergePoolRoundRobin(lists)
}

export const getList = (source: Source, refresh = false): Promise<string[]> => {
  const task = poolQueue.then(async () => {
    if (source !== 'all') {
      const words = await fetchSource(source)
      return words.length
        ? hotSearchActions.setList(source, shuffleTake(words))
        : (hotSearchState.sourceList[source] ?? [])
    }

    let pool = await loadPool()
    if (refresh || pool.stale || pool.words.length < POOL_MIN) {
      const fresh = await fetchPool('all')
      if (fresh.length) {
        await savePool(fresh)
        pool = { words: fresh, stale: false }
      }
    }
    if (!pool.words.length) return hotSearchState.sourceList[source] ?? []
    return hotSearchActions.setList(source, shuffleTake(pool.words))
  })
  poolQueue = task.then(
    () => undefined,
    () => undefined
  )
  return task
}
