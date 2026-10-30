import hotSearchState, { type Source, type HotSearchModule } from '@/store/hotSearch/state'
import hotSearchActions from '@/store/hotSearch/action'
import musicSdk from '@/utils/musicSdk'
import { getData, saveData } from '@/plugins/storage'
import { storageDataPrefix } from '@/config/constant'

/*
  热搜展示语义 —— 与下游 1:1（2026-10-30，搜索域第二段接手）。

  下游（`UnifiedOnlineSearchScreen.kt:587-609` + `OnlineSearchService.kt:2346-2368`）：
    · 池子最多 400 词，落盘供**首帧**直接渲染；
    · 界面**每次只随机展示 18 条**（`pool.shuffled().take(18)`）；
    · 「刷新」= `hotSearchRevision++` → **池 < 40 才联网重拉**，否则只在同一个池里重新洗牌；
    · 池空 / 重拉失败 → **不动界面**，保住已展示内容。

  ⚠️ 这里原来是「按日轮转、每次 20 条、全部看完弹『今日暂无更多热门搜索』」（旧 `BATCH_SIZE`
  + `@hot_search_rotation`）。那不是下游行为，已删；轮转记录不再读写，`@hot_search_rotation`
  留键待退役（`config/constant.ts:81`）。
  ⚠️ 池快照键 `@hot_search_pool`（`config/constant.ts:91`，数据域已登记）。
*/
const SHOW_SIZE = 18
const POOL_MIN = 40

interface PoolSnapshot {
  savedAt: number
  words: string[]
}

/** 池快照：读盘失败或形状不对都当空池，由调用方决定要不要回源 */
const loadPool = async (): Promise<string[]> => {
  const saved = await getData<PoolSnapshot>(storageDataPrefix.hotSearchPool)
  if (!saved || !Array.isArray(saved.words)) return []
  return normalize(saved.words).slice(0, ALL_POOL_LIMIT)
}

const savePool = (words: string[]) => {
  const snapshot: PoolSnapshot = { savedAt: Date.now(), words: words.slice(0, ALL_POOL_LIMIT) }
  return saveData(storageDataPrefix.hotSearchPool, snapshot)
}

/**
 * 洗 18 条：Fisher-Yates。
 * ⚠️ 不要写成 `sort(() => Math.random() - .5)`：那个洗牌分布不均，靠前的词会明显更容易
 * 出现在首屏，等于把下游的「随机 18」变成「前 18 名偶尔换位」。
 */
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
  // 与 `store/hotSearch/state.ts` 用同一个收口类型，别在别处再 `as any`
  const hotSearch = (musicSdk[source] as { hotSearch?: HotSearchModule } | undefined)?.hotSearch
  if (!hotSearch) return []
  try {
    const result = await hotSearch.getList()
    return normalize(result.list)
  } catch {
    return []
  }
}

/*
  「全部平台」池的合并顺序与上限 —— 与下游 1:1（2026-10-30）。

  下游 `fetchHotSearchPool()`（`F:\Work\XTCMusic\xktmusic\...\data\online\OnlineSearchService.kt`，
  用 `Select-String "fun fetchHotSearchPool"` 定位，别照抄行号：该文件 `Get-Content` 与 `Select-String`
  的行号有 3~24 行偏差）的算法是：

    五平台并行拉取（失败静默跳过）→ 按**平台内排名字典序轮转**（第 0 名逐平台各取一个、
    再第 1 名、第 2 名…）→ 全局 `seen` 去重（先见先留）→ `merged.size < 400` 为上限。

  ⚠️ 这里原来不是这个口径：旧实现按「跨平台出现次数 + 最小排名」排序，等于把「多平台都在推」
  的词顶到最前，且没有上限。那不是下游的行为，也不是 1:1。
  ⚠️ 平台顺序也照下游的 `listOf("tx","wy","kg","kw","mg")`，不是 `store/hotSearch/state.ts`
  的注册顺序 —— 注册顺序只决定「哪些平台可用」，不决定轮转先后。
*/
const ALL_POOL_SOURCE_ORDER: LX.OnlineSource[] = ['tx', 'wy', 'kg', 'kw', 'mg']
const ALL_POOL_LIMIT = 400

/** 五平台并行拉取后按排名轮转合并：第 0 名逐平台各取一个 → 第 1 名 → …，全局去重，上限 400 */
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
  // 只保留既在注册表里、又在下游轮转顺序里的平台（缺 hotSearch 模块的平台不会进注册表）
  const sources = ALL_POOL_SOURCE_ORDER.filter((item) => registered.includes(item))
  const lists = await Promise.all(sources.map(fetchSource))
  return mergePoolRoundRobin(lists)
}

export const getList = (source: Source, refresh = false): Promise<string[]> => {
  // ⚠️ `refresh` 已不改变行为：下游语义下「进页面」与「点刷新」都是**重新洗牌 + 池薄才回源**。
  // 保留这个参数只为兼容既有调用点（`BlankView/HotSearch.tsx` 会传 true），不要据此以为这里有两条分支。
  void refresh
  const task = poolQueue.then(async () => {
    if (source !== 'all') {
      // 单平台分支：不落池快照（下游只有统一池这一个键），取到就洗 18 条。
      const words = await fetchSource(source)
      return words.length
        ? hotSearchActions.setList(source, shuffleTake(words))
        : hotSearchState.sourceList[source] ?? []
    }

    let pool = await loadPool()
    if (pool.length < POOL_MIN) {
      // 池未建立或太薄（首次 / 五平台都失败过）：无痕重拉并落盘。
      // 单平台失败静默跳过，只要池里还有别的平台的词照用。
      const fresh = await fetchPool('all')
      if (fresh.length) {
        await savePool(fresh)
        pool = fresh
      }
    }
    // 池空 → 不动界面，把当前展示原样退回（下游 `if (pool.isNotEmpty())` 同口径）
    if (!pool.length) return hotSearchState.sourceList[source] ?? []
    return hotSearchActions.setList(source, shuffleTake(pool))
  })
  poolQueue = task.then(
    () => undefined,
    () => undefined
  )
  return task
}
