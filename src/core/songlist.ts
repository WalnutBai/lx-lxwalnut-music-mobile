import songlistState, {
  type TagInfo,
  type ListDetailInfo,
  type ListInfo,
} from '@/store/songlist/state'
import songlistActions from '@/store/songlist/action'
import { deduplicationList, toNewMusicInfo } from '@/utils'
import musicSdk from '@/utils/musicSdk'
import { log } from '@/utils/log'
import { assertQishuiEnabled } from '@/core/qishui'

interface DetailPageCache {
  data: ListDetailInfo
  sourcePage: number
}
type LimitDetailCache = Map<string, DetailPageCache | ListDetailInfo['list']>
type CacheValue = LimitDetailCache | ListInfo

const cache = new Map<string, CacheValue>()
const LIST_LOAD_LIMIT = 30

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
  assertQishuiEnabled(source)
  let pageKey = `slist__${source}__${sortId}__${tabId}__${page}`

  let listCache = cache.get(pageKey) as ListInfo
  if (listCache) {
    if (isRefresh) cache.delete(pageKey)
    else return listCache
  }

  return musicSdk[source]?.songList.getList(sortId, tabId, page).then((result: ListInfo) => {
    cache.set(pageKey, result)
    return result
    // if (pageKey != listInfo.key) return
    // setList(result, tabId, sortId, page)
  })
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
  page: number
): Promise<ListDetailInfo> => {
  assertQishuiEnabled(source)
  const listKey = `sdetail__${source}__${id}`
  const prevPageKey = `sdetail__${source}__${id}__${page - 1}`
  const tempListKey = `sdetail__${source}__${id}__temp`
  const tempSourcePageKey = `${tempListKey}__source_page`

  let listCache = cache.get(listKey) as LimitDetailCache
  if (!listCache) cache.set(listKey, (listCache = new Map()))
  let sourcePage = (listCache.get(tempSourcePageKey) as number | undefined) ?? 0
  const prevPageData = listCache.get(prevPageKey) as DetailPageCache
  if (prevPageData) sourcePage = prevPageData.sourcePage

  return (
    musicSdk[source]?.songList
      .getListDetail(id, sourcePage + 1)
      .then(async (result: ListDetailInfo) => {
        if (listCache !== cache.get(listKey)) {
          cache.set(listKey, (listCache = new Map()))
        }
        const rawCount = result.list.length
        result.list = deduplicationList(
          result.list.map((m) => toNewMusicInfo(m)).filter(Boolean) as LX.Music.MusicInfoOnline[]
        )
        console.log('[DEBUG-QQ-PLAYLIST] core-page', {
          source,
          id: String(id),
          requestedPage: page,
          sourcePage,
          rawCount,
          normalizedCount: result.list.length,
          total: result.total,
          sourceLimit: result.limit,
          cacheKeys: Array.from(listCache.keys()).filter((key) => typeof key === 'string'),
        })
        let p = page
        const tempList = listCache.get(tempListKey) as ListDetailInfo['list']
        if (tempList) {
          listCache.delete(tempListKey)
          listCache.delete(tempSourcePageKey)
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
          if (
            result.list.length < LIST_LOAD_LIMIT &&
            sourcePage < Math.ceil(result.total / result.limit)
          ) {
            listCache.set(tempListKey, result.list.splice(0, LIST_LOAD_LIMIT))
            listCache.set(tempSourcePageKey, sourcePage)
            console.log('[DEBUG-QQ-PLAYLIST] temp-page', {
              source,
              id: String(id),
              requestedPage: page,
              sourcePage,
              tempCount: (listCache.get(tempListKey) as ListDetailInfo['list']).length,
            })
            return getListDetailLimit(source, id, page)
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
        console.log('[DEBUG-QQ-PLAYLIST] page-result', {
          source,
          id: String(id),
          requestedPage: page,
          found: Boolean(pageData),
          finalCount: pageData?.data?.list?.length ?? 0,
        })
        if (!pageData) throw new Error(`歌单分页数据为空: ${source}/${id}/page=${page}`)
        return pageData.data
      }) ?? Promise.reject(new Error('source not found'))
  )
}

/**
 * Set list detail basic info before loading (for reload after failure)
 * @param source
 * @param tagId
 * @param sortId
 */
export const setListDetailInfo: typeof songlistActions.setListDetailInfo = (source, id) => {
  clearListDetail()
  songlistActions.setListDetailInfo(source, id)
}
export const setListDetail: typeof songlistActions.setListDetail = (result, id, page) => {
  return songlistActions.setListDetail(result, id, page)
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
  assertQishuiEnabled(source)
  const listKey = `sdetail__${source}__${id}`
  const pageKey = `sdetail__${source}__${id}__${page}`

  let listCache = cache.get(listKey) as LimitDetailCache
  if (!listCache || isRefresh) {
    cache.set(listKey, (listCache = new Map()))
  }

  let pageCache = listCache.get(pageKey) as DetailPageCache
  if (pageCache) return pageCache.data

  return getListDetailLimit(source, id, page)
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
  assertQishuiEnabled(source)
  if (source === 'qs') {
    const result = await musicSdk[source]!.songList.getListDetail(id, 1)
    return deduplicationList(
      result.list.map((m) => toNewMusicInfo(m)).filter(Boolean) as LX.Music.MusicInfoOnline[]
    )
  }

  const listKey = `sdetail__${source}__${id}`
  let listCache = cache.get(listKey) as LimitDetailCache
  if (!listCache || isRefresh) {
    cache.set(listKey, (listCache = new Map()))
  }

  const loadData = async (page: number): Promise<ListDetailInfo> => {
    const pageKey = `sdetail__${source}__${id}__${page}`
    let pageCache = listCache.get(pageKey) as DetailPageCache
    if (pageCache) return pageCache.data
    return getListDetailLimit(source, id, page)
  }

  // ⚠️ 铁律：这里是「逐页串行」拉完整张表，不要再写成递归版 loadDetail。
  // 旧实现是
  //   loadData(1).then((result) => { const loadDetail = (p = 2) => p == maxPage ? ... : loadDetail(p+1)... ; return loadDetail() })
  // 函数体 `a == b ? X : Y` 会先求值 `++a`，所以每次 loadDetail(p) 都在真正发请求之前
  // 就改写了外层 p，递归调用点读到的一直是旧值 → 同一页被反复请求、且每进一层把整棵
  // 子树再展开一遍（4639 首 / 30 = 155 页 → 指数级扇出）。真机日志表现：
  // requestedPage=2,3,4... 一路单调递增、没有收敛、卡在歌单详情页出不来。
  // 2026-09-15 由真机日志定位（[DEBUG-QQ-PLAYLIST] core-page 序列）。
  const allList: LX.Music.MusicInfoOnline[] = []
  let page = 1
  let maxPage = 1
  const startedAt = Date.now()
  // 逐页拉，直到某页为空或越过 maxPage 为止
  // eslint-disable-next-line no-constant-condition
  while (true) {
    const result = await loadData(page)
    allList.push(...(result.list as LX.Music.MusicInfoOnline[]))
    maxPage = Math.ceil(result.total / result.limit)
    if (!result.list.length || result.list.length < result.limit || page >= maxPage) break
    page++
  }
  if (global.lx.isEnableLog)
    log.info('[歌单整表] getListDetailAll 完成', {
      source,
      id: String(id),
      pages: page,
      maxPage,
      total: allList.length,
      costMs: Date.now() - startedAt,
    })
  return deduplicationList(allList)
}

export const clearListDetailCache = (source: LX.OnlineSource, id: string) => {
  const listKey = `sdetail__${source}__${id}`
  if (cache.has(listKey)) {
    cache.delete(listKey)
  }
  if (source === 'kg') {
    try {
      const kgSongList = require('@/utils/musicSdk/kg/songList').default
      kgSongList.evictDetailCache?.(id)
    } catch {}
  }
}
