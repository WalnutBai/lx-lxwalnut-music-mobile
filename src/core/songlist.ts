import { capturePlaylistAccount, isCurrentPlaylistAccount } from './platformPlaylistSession'
import songlistState, {
  type TagInfo,
  type ListDetailInfo,
  type ListInfo,
} from '@/store/songlist/state'
import songlistActions from '@/store/songlist/action'
import { deduplicationList, toNewMusicInfo } from '@/utils'
import musicSdk from '@/utils/musicSdk'
import { logListHead } from '@/utils/debugLog'

interface DetailPageCache {
  data: ListDetailInfo
  sourcePage: number
}
type LimitDetailCache = {
  pages: Map<string, DetailPageCache | ListDetailInfo['list']>
  pending: Map<number, Promise<ListDetailInfo>>
  account?: ReturnType<typeof capturePlaylistAccount>
  refresh: boolean
  stale?: boolean
  readers: number
}
type CacheValue = LimitDetailCache | ListInfo

const cache = new Map<string, CacheValue>()
const LIST_LOAD_LIMIT = 30

const normalizeListDetailId = (source: LX.OnlineSource, id: string) => {
  const raw = String(id)
  if (source === 'wy' || source === 'tx') {
    const numeric = raw.replace(source === 'wy' ? /^wy__/ : /^tx__/, '')
    if (/^\d+$/.test(numeric)) return numeric
  }
  if (source === 'kg' && raw.startsWith('kg__')) return raw.slice(4)
  if (!/[?&:/]/.test(raw)) return raw
  const m = raw.match(/(?:^|[?&])id=(\d+)/) || raw.match(/\/playlist\/(\d+)/)
  return m?.[1] || raw.replace(/^[a-z]+__/, '')
}

const detailKey = (source: LX.OnlineSource, id: string) =>
  `sdetail__${source}__${normalizeListDetailId(source, id)}`

const getDetailCache = (source: LX.OnlineSource, id: string, refresh: boolean) => {
  const key = detailKey(source, id)
  let entry = cache.get(key) as LimitDetailCache | undefined
  if (
    !entry ||
    (entry.account && !isCurrentPlaylistAccount(entry.account)) ||
    (refresh && (entry.stale || !(entry.refresh && (entry.pending.size || entry.readers))))
  ) {
    const account =
      source === 'tx' || source === 'wy' || source === 'kg'
        ? capturePlaylistAccount(source)
        : undefined
    entry = { pages: new Map(), pending: new Map(), account, refresh, readers: 0 }
    cache.set(key, entry)
  }
  return entry
}

const assertCurrentDetail = (key: string, entry: LimitDetailCache) => {
  if (entry !== cache.get(key) || (entry.account && !isCurrentPlaylistAccount(entry.account)))
    throw new Error('歌单请求已失效')
}

/**
 * Get tag list
 * @param source
 * @returns
 */
export const getTags = async <T extends LX.OnlineSource>(source: T) => {
  if (songlistState.tags[source]) return songlistState.tags[source] as TagInfo<T>
  const info = await (musicSdk[source]?.songList.getTags() as Promise<TagInfo<T>>)
  songlistActions.setTags(info, source)
  return info
}

/**
 * Set list basic info before loading (for reload after failure)
 * @param source
 * @param tagId
 * @param sortId
 */
export const setListInfo: typeof songlistActions.setListInfo = (source, tagId, sortId) => {
  clearList()
  songlistActions.setListInfo(source, tagId, sortId)
}
/**
 * Set list info
 * @param result
 * @param tagId
 * @param sortId
 * @param page
 * @returns
 */
export const setList: typeof songlistActions.setList = (result, tagId, sortId, page) => {
  return songlistActions.setList(result, tagId, sortId, page)
}

export const clearList = () => {
  songlistActions.clearList()
}

/**
 * Get songlist list
 * @param source Songlist source
 * @param tabId Type id
 * @param sortId Sort id
 * @param page Page number
 * @param isRefresh Whether to skip cache
 * @returns
 */
export const getList = async (
  source: LX.OnlineSource,
  tabId: string,
  sortId: string,
  page: number,
  isRefresh = false
): Promise<ListInfo> => {
  let pageKey = `slist__${source}__${sortId}__${tabId}__${page}`

  let listCache = cache.get(pageKey) as ListInfo
  if (listCache) {
    if (isRefresh) cache.delete(pageKey)
    else {
      console.log(
        `[LIST][recommend] cache_hit source=${source} tagId=${tabId} sortId=${sortId} page=${page} count=${listCache.list.length}`
      )
      return listCache
    }
  }

  console.log(
    `[LIST][recommend] fetch_start source=${source} tagId=${tabId} sortId=${sortId} page=${page}`
  )
  try {
    const result = await musicSdk[source]?.songList.getList(sortId, tabId, page)
    cache.set(pageKey, result)
    console.log(
      `[LIST][recommend] upstream_result source=${source} count=${result.list.length} total=${result.total} limit=${result.limit}`
    )
    return result
  } catch (err: any) {
    console.error(
      `[LIST][recommend] fetch_failed source=${source} tagId=${tabId} sortId=${sortId} page=${page} name=${
        err?.name
      } message=${err?.message} stack=${err?.stack} hint=songlist_not_implemented_if_reading_getList_or_then`,
      err instanceof Error ? err.message : err
    )
    throw err
  }
}

/**
 * Get paginated songs from songlist detail (for local page size control)
 * @param source Source
 * @param id Songlist id
 * @param page Page number
 * @returns
 */
const getListDetailLimit = async (
  source: LX.OnlineSource,
  id: string,
  page: number,
  entry: LimitDetailCache
): Promise<ListDetailInfo> => {
  id = normalizeListDetailId(source, id)
  const listKey = detailKey(source, id)
  assertCurrentDetail(listKey, entry)
  if (entry.stale) throw new Error('歌单读取期间发生修改，请重试')
  const cached = entry.pages.get(`${listKey}__${page}`) as DetailPageCache | undefined
  if (cached) return cached.data
  const existing = entry.pending.get(page)
  if (existing) return existing
  const prevPageKey = `sdetail__${source}__${id}__${page - 1}`
  const tempListKey = `sdetail__${source}__${id}__temp`

  const listCache = entry.pages
  let sourcePage = 0
  {
    const prevPageData = listCache.get(prevPageKey) as DetailPageCache
    if (prevPageData) sourcePage = prevPageData.sourcePage
  }

  console.log(
    `[LIST][detail] fetch_start source=${source} id=${id} page=${page} upstream_page=${sourcePage + 1}`
  )

  const task = (
    musicSdk[source]?.songList.getListDetail(id, sourcePage + 1).then((result: ListDetailInfo) => {
      assertCurrentDetail(listKey, entry)
      if (entry.stale) throw new Error('歌单读取期间发生修改，请重试')
      result.list = deduplicationList(
        result.list.map((m) => toNewMusicInfo(m)).filter(Boolean) as LX.Music.MusicInfoOnline[]
      )
      let p = page
      const batchSize = result.list.length
      const tempList = listCache.get(tempListKey) as ListDetailInfo['list']
      if (tempList) {
        listCache.delete(tempListKey)
        listCache.set(`sdetail__${source}__${id}__${p}`, {
          data: {
            ...result,
            list: [...tempList, ...result.list.splice(0, LIST_LOAD_LIMIT - tempList.length)],
            page: p,
            limit: LIST_LOAD_LIMIT,
          },
          sourcePage,
        })
        p++
      }
      sourcePage++
      do {
        //
        if (
          result.list.length < LIST_LOAD_LIMIT &&
          (sourcePage - 1) * result.limit + batchSize < result.total
        ) {
          listCache.set(tempListKey, result.list.splice(0, LIST_LOAD_LIMIT))
          break
        }
        listCache.set(`sdetail__${source}__${id}__${p}`, {
          data: {
            ...result,
            list: result.list.splice(0, LIST_LOAD_LIMIT),
            page: p,
            limit: LIST_LOAD_LIMIT,
          },
          sourcePage,
        })
        p++
      } while (result.list.length > 0)
      const pageData = listCache.get(`sdetail__${source}__${id}__${page}`) as DetailPageCache
      if (!pageData) throw new Error(`歌单分页数据为空: ${source}/${id}/page=${page}`)
      return pageData.data
    }) ?? Promise.reject(new Error(`歌单详情 SDK 不存在：source=${source}`))
  )
    .catch((err: any) => {
      console.error(
        `[LIST][detail] fetch_failed source=${source} id=${id} page=${page} upstream_page=${
          sourcePage + 1
        } name=${err?.name} message=${err?.message} stack=${err?.stack}`,
        err instanceof Error ? err.message : err
      )
      throw err
    })
    .finally(() => entry.pending.delete(page))
  entry.pending.set(page, task)
  return task
}

/**
 * Set list detail basic info before loading (for reload after failure)
 * @param source
 * @param tagId
 * @param sortId
 */
export const setListDetailInfo: typeof songlistActions.setListDetailInfo = (source, id) => {
  songlistActions.setListDetailInfo(source, id)
}
export const setListDetail: typeof songlistActions.setListDetail = (result, id, page) => {
  const merged = songlistActions.setListDetail(result, id, page)
  return merged
}

export const clearListDetail = () => {
  songlistActions.clearListDetail()
}

/**
 * Get single page songs from songlist
 * @param id Songlist id
 * @param source Songlist source
 * @param isRefresh Whether to skip cache
 * @returns
 */
export const getListDetail = async (
  id: string,
  source: LX.OnlineSource,
  page: number,
  isRefresh = false
): Promise<ListDetailInfo> => {
  const existing = cache.get(detailKey(source, id)) as LimitDetailCache | undefined
  const entry = getDetailCache(source, id, isRefresh || (page === 1 && !!existing?.stale))
  const pageCache = entry.pages.get(`${detailKey(source, id)}__${page}`) as
    | DetailPageCache
    | undefined
  if (pageCache) {
    logListHead(
      'local_page_cache_hit',
      pageCache.data.list,
      `source=${source} id=${id} page=${page}`
    )
  }
  return getListDetailLimit(source, id, page, entry)
}

export const getPlaylistDetailGeneration = (
  source: LX.OnlineSource,
  id: string
): object | undefined => cache.get(detailKey(source, id))

export const needsPlaylistPageRebuild = (
  source: LX.OnlineSource,
  id: string,
  page: number,
  displayedGeneration?: object
) => {
  if (page < 2) return false
  const key = detailKey(source, id)
  const entry = cache.get(key) as LimitDetailCache | undefined
  return (displayedGeneration != null && displayedGeneration !== entry) || !!entry?.stale
}

export const getFreshPlaylistPrefix = async (
  source: LX.OnlineSource,
  id: string,
  throughPage: number,
  isRefresh = false
) => {
  const existing = cache.get(detailKey(source, id)) as LimitDetailCache | undefined
  const entry = getDetailCache(source, id, isRefresh || !!existing?.stale)
  const list: LX.Music.MusicInfoOnline[] = []
  entry.readers++
  try {
    let metadata: ListDetailInfo['info'] | undefined
    for (let page = 1; ; page++) {
      const result = await getListDetailLimit(source, id, page, entry)
      metadata ??= result.info
      list.push(...result.list)
      if (
        !result.list.length ||
        page >= throughPage ||
        page >= Math.ceil(result.total / result.limit)
      ) {
        assertCurrentDetail(detailKey(source, id), entry)
        if (entry.stale) throw new Error('歌单读取期间发生修改，请重试')
        return { ...result, info: metadata, list }
      }
    }
  } finally {
    entry.readers--
  }
}

/**
 * Get all songs from songlist
 * @param id Songlist id
 * @param source Songlist source
 * @param isRefresh Whether to skip cache
 * @returns
 */
export const getListDetailAll = async (
  source: LX.OnlineSource,
  id: string,
  isRefresh = false
): Promise<LX.Music.MusicInfoOnline[]> => {
  const existing = cache.get(detailKey(source, id)) as LimitDetailCache | undefined
  const entry = getDetailCache(source, id, isRefresh || !!existing?.stale)
  entry.readers++
  try {
    const loadData = async (page: number) => getListDetailLimit(source, id, page, entry)

    const allList: LX.Music.MusicInfoOnline[] = []
    let page = 1
    let maxPage = 1
    // eslint-disable-next-line no-constant-condition
    while (true) {
      const result = await loadData(page)
      allList.push(...(result.list as LX.Music.MusicInfoOnline[]))
      maxPage = Math.ceil(result.total / result.limit)
      if (!result.list.length || result.list.length < result.limit || page >= maxPage) break
      page++
    }
    assertCurrentDetail(detailKey(source, id), entry)
    if (entry.stale) throw new Error('歌单读取期间发生修改，请重试')
    return deduplicationList(allList)
  } finally {
    entry.readers--
  }
}

export const forEachListDetailPage = async (
  source: LX.OnlineSource,
  id: string,
  onPage: (
    list: LX.Music.MusicInfoOnline[],
    page: number,
    total: number
  ) => void | false | Promise<void | false>,
  isRefresh = false
): Promise<{ pages: number; total: number; costMs: number }> => {
  const existing = cache.get(detailKey(source, id)) as LimitDetailCache | undefined
  const entry = getDetailCache(source, id, isRefresh || !!existing?.stale)
  entry.readers++
  try {
    const loadData = async (page: number) => getListDetailLimit(source, id, page, entry)

    const startedAt = Date.now()
    let page = 1
    let maxPage = 1
    let total = 0
    let head: LX.Music.MusicInfoOnline[] = []
    // eslint-disable-next-line no-constant-condition
    while (true) {
      const result = await loadData(page)
      const list = (result.list ?? []) as LX.Music.MusicInfoOnline[]
      maxPage = Math.ceil(result.total / result.limit)
      total = result.total
      if (!head.length) head = list
      if (list.length && (await onPage(list, page, result.total)) === false) break
      if (!list.length || list.length < result.limit || page >= maxPage) break
      page++
    }
    assertCurrentDetail(detailKey(source, id), entry)
    const stat = { pages: page, total, costMs: Date.now() - startedAt }
    logListHead(
      'page_fetch_done',
      head,
      `source=${source} id=${id} pages=${stat.pages} total=${stat.total} costMs=${stat.costMs} isRefresh=${isRefresh}`
    )
    return stat
  } finally {
    entry.readers--
  }
}

export const resetPlatformPlaylistDetail = (source: 'wy' | 'tx' | 'kg') => {
  const prefix = 'sdetail__' + source + '__'
  for (const key of cache.keys()) if (key.startsWith(prefix)) cache.delete(key)
  if (songlistState.listDetailInfo.source === source) songlistActions.clearListDetail()
}

export const clearListDetailCache = (source: LX.OnlineSource, id: string) => {
  id = normalizeListDetailId(source, id)
  cache.delete(detailKey(source, id))
  if (source === 'kg') {
    try {
      const kgSongList = require('@/utils/musicSdk/kg/songList').default
      kgSongList.evictDetailCache?.(id)
    } catch {}
  }
}

export const markPlaylistDetailStale = (source: LX.OnlineSource, id: string) => {
  const entry = cache.get(detailKey(source, id)) as LimitDetailCache | undefined
  if (entry) entry.stale = true
}

export const capturePlaylistDetailRead = (source: LX.OnlineSource, id: string) => {
  const key = detailKey(source, id)
  const entry = cache.get(key) as LimitDetailCache | undefined
  return () =>
    !!entry &&
    cache.get(key) === entry &&
    !entry.stale &&
    (!entry.account || isCurrentPlaylistAccount(entry.account))
}
