import hotSearchState, { type Source } from '@/store/hotSearch/state'
import hotSearchActions from '@/store/hotSearch/action'
import musicSdk from '@/utils/musicSdk'
import { getData, saveData } from '@/plugins/storage'
import { storageDataPrefix } from '@/config/constant'

const BATCH_SIZE = 20

interface RotationPage {
  current: string[]
  seen: string[]
}

interface RotationState {
  date: string
  pages: Partial<Record<Source, RotationPage>>
}
let rotationQueue: Promise<void> = Promise.resolve()

const normalize = (list: string[]) => [...new Set(list.map((item) => item.trim()).filter(Boolean))]

const loadRotation = async (): Promise<RotationState> => {
  const now = new Date()
  const date = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
  const saved = await getData<RotationState>(storageDataPrefix.hotSearchRotation)
  return saved?.date === date ? saved : { date, pages: {} }
}

const fetchSource = async (source: LX.OnlineSource): Promise<string[]> => {
  const hotSearch = musicSdk[source]?.hotSearch
  if (!hotSearch) return []
  try {
    const result = await hotSearch.getList()
    return normalize(result.list)
  } catch {
    return []
  }
}

const fetchPool = async (source: Source): Promise<string[]> => {
  if (source !== 'all') return fetchSource(source)

  const sources = hotSearchState.sources.filter((item): item is LX.OnlineSource => item !== 'all')
  const lists = await Promise.all(sources.map(fetchSource))
  const stats = new Map<string, { count: number; rank: number }>()
  for (const list of lists) {
    list.forEach((keyword, rank) => {
      const previous = stats.get(keyword)
      stats.set(keyword, {
        count: (previous?.count ?? 0) + 1,
        rank: Math.min(previous?.rank ?? rank, rank),
      })
    })
  }
  return Array.from(stats)
    .sort((a, b) => b[1].count - a[1].count || a[1].rank - b[1].rank || a[0].localeCompare(b[0]))
    .map(([keyword]) => keyword)
}

export const getList = (source: Source, refresh = false): Promise<string[]> => {
  const task = rotationQueue.then(async () => {
    const rotation = await loadRotation()
    const savedPage = rotation.pages[source]
    const page =
      savedPage && Array.isArray(savedPage.current) && Array.isArray(savedPage.seen)
        ? savedPage
        : { current: [], seen: [] }

    if (!refresh && page.current.length) {
      return hotSearchActions.setList(source, page.current)
    }

    const pool = await fetchPool(source)
    if (!pool.length) return hotSearchActions.setList(source, page.current)

    const seen = new Set(page.seen)
    const next = pool.filter((keyword) => !seen.has(keyword)).slice(0, BATCH_SIZE)
    if (!next.length) return hotSearchActions.setList(source, page.current)

    for (const keyword of next) seen.add(keyword)
    rotation.pages[source] = { current: next, seen: Array.from(seen) }
    await saveData(storageDataPrefix.hotSearchRotation, rotation)
    return hotSearchActions.setList(source, next)
  })
  rotationQueue = task.then(
    () => undefined,
    () => undefined
  )
  return task
}
