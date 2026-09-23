import songlistState, {
  type TagInfo,
  type ListDetailInfo,
  type ListInfo,
} from '@/store/songlist/state'
import songlistActions from '@/store/songlist/action'
import { deduplicationList, toNewMusicInfo } from '@/utils'
import musicSdk from '@/utils/musicSdk'
import { assertQishuiEnabled } from '@/core/qishui'
import { logListHead } from '@/utils/debugLog'

interface DetailPageCache {
  data: ListDetailInfo
  sourcePage: number
}
type LimitDetailCache = Map<string, DetailPageCache | ListDetailInfo['list']>
type CacheValue = LimitDetailCache | ListInfo

const cache = new Map<string, CacheValue>()
const LIST_LOAD_LIMIT = 30

/**
 * 把歌单 id 归一化成「源内唯一标识」，专供缓存 key 使用。
 * 与 core/syncSourceList.ts 的 getSourceListId 同口径：
 * 只有「带分隔符的 URL 形态」才抽数字 id，纯数字/纯字符串原样保留。
 * ⚠️ 不要无条件抽数字 —— 酷狗/酷我的裸 id 本身就可能含数字子串，误抽会串歌单。
 */
const normalizeListDetailId = (source: LX.OnlineSource, id: string) => {
  const raw = String(id)
  if (!/[?&:/]/.test(raw)) return raw
  const m = raw.match(/(?:^|[?&])id=(\d+)/) || raw.match(/\/playlist\/(\d+)/)
  return m?.[1] || raw.replace(/^[a-z]+__/, '')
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
  assertQishuiEnabled(source)
  let pageKey = `slist__${source}__${sortId}__${tabId}__${page}`

  let listCache = cache.get(pageKey) as ListInfo
  if (listCache) {
    if (isRefresh) cache.delete(pageKey)
    else {
      console.log(
        `[推荐歌单] 命中缓存 source=${source} tagId=${tabId} sortId=${sortId} page=${page} 条数=${listCache.list.length}`
      )
      return listCache
    }
  }

  console.log(`[推荐歌单] 发起拉取 source=${source} tagId=${tabId} sortId=${sortId} page=${page}`)
  try {
    const result = await musicSdk[source]?.songList.getList(sortId, tabId, page)
    // ⚠️ 上面这行在 `musicSdk[source]` 缺失时会对 undefined 取属性 → TypeError。
    //    以前这个 TypeError 直接被调用方的 .catch(() => setStatus('error')) 吞掉，
    //    界面只剩「加载失败」，完全看不到是「源不存在」还是「接口挂了」。保留原写法，
    //    但把结果与异常都打出来。2026-09-19
    cache.set(pageKey, result)
    console.log(
      `[推荐歌单] 上游返回 source=${source} 条数=${result.list.length} total=${result.total} limit=${result.limit}`
    )
    return result
  } catch (err: any) {
    console.error(
      `[推荐歌单 ✗] 拉取失败 source=${source} tagId=${tabId} sortId=${sortId} page=${page}：name=${
        err?.name
      } message=${err?.message} stack=${err?.stack}（若 message 里出现 reading 'getList'/'then'，说明该源在 musicSdk 里没有 songList 实现）`,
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
  page: number
): Promise<ListDetailInfo> => {
  assertQishuiEnabled(source)
  // ⚠️ 缓存 key 必须先归一化 id。
  // 同一个歌单在 App 里有两种 id 形态：详情页拿到的分享链接
  // `https://music.163.com/m/playlist?id=7214909659&creatorId=6375382268`，
  // 而收藏 / 更新歌单走的是 `7214909659`（getSourceListId 会剥成数字）。
  // 用原始 id 拼 key 会让这两条路各自缓存一份、互不复用 —— 于是
  // 「收藏这首 4639 首的歌单」就要从 0 重新串行拉 155 页，
  // 而详情页刚拉过的那 155 页白拉。归一化后两条路共享同一份缓存。
  id = normalizeListDetailId(source, id)
  const listKey = `sdetail__${source}__${id}`
  const prevPageKey = `sdetail__${source}__${id}__${page - 1}`
  const tempListKey = `sdetail__${source}__${id}__temp`

  let listCache = cache.get(listKey) as LimitDetailCache
  if (!listCache) cache.set(listKey, (listCache = new Map()))
  let sourcePage = 0
  {
    const prevPageData = listCache.get(prevPageKey) as DetailPageCache
    if (prevPageData) sourcePage = prevPageData.sourcePage
  }

  // 不受日志开关门控：歌单加载失败必须能在 Metro 里直接看到「请求了谁、拿到什么」。
  console.log(
    `[歌单详情] 发起拉取 source=${source} id=${id} page=${page} 上游页=${sourcePage + 1}`
  )

  return (
    musicSdk[source]?.songList
      .getListDetail(id, sourcePage + 1)
      .then((result: ListDetailInfo) => {
        if (listCache !== cache.get(listKey)) {
          cache.set(listKey, (listCache = new Map()))
        }
        result.list = deduplicationList(
          result.list.map((m) => toNewMusicInfo(m)).filter(Boolean) as LX.Music.MusicInfoOnline[]
        )
        console.log(
          `[歌单详情] 上游返回 source=${source} id=${id} 上游页=${sourcePage + 1} 本批=${result.list.length} total=${result.total} limit=${result.limit}`
        )
        // 排序取证①：上游接口给回来的顺序（本批 = 加入去重后的完整一批，尚未被页面切分）
        logListHead(
          '上游返回',
          result.list,
          `source=${source} id=${id} 上游页=${sourcePage + 1} 本批=${result.list.length} total=${result.total}`
        )
        let p = page
        // ⚠️ 本批上游实际返回的总条数，必须在进循环前记录：循环里 result.list 会被
        //    splice 逐个消费掉，循环中再读它只会读到「剩余未切分」的数量。
        //    下面续拉判据要用它判断「本批取完是否已到 total 边界」。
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
          // ⚠️ 续拉判据：本批剩下的条数不足一页时，才把这点余数暂存 temp、
          // 留待下一批来拼。绝不能再用 `sourcePage < Math.ceil(total / result.limit)`
          // 去推算「还能拉几批」——`result.limit` 是 SDK 声明的单批容量（wy=1000），
          // 拿它除 total 会把批数算少，一旦服务端单批给不足（990/900/30），
          // 就会提前 break，把歌单尾部的歌整段丢掉。
          // 这里改用「本批起点 + 一页是否仍在 total 之内」判断，total 是服务端给的总量，
          // limit 只用于定位本批起点，不再参与批数推算。
          //
          // ⚠️ 2026-09-24 修正：光有上面那条还不够，必须同时确认「本批取完仍未到 total 边界」。
          //    各源返回的 result.limit 语义并不统一：wy/mg 是稳定的单批容量，而 tx 是
          //    「songs.length + 1」的伪造值且一次返回整个歌单（实测歌单 799262435：
          //    total=1235、limit=1236、本批 1235 首）。此时 `(1-1)*1236 + 30 = 30 <= 1235`
          //    成立，于是最后剩下的 5 首被误判成「不足一页、等下一批来拼」park 进 temp。
          //    而上游其实已经给完，temp 永远不会被「下一批」消费 —— 它只会被下一次
          //    *任意页* 的请求（temp key 不带页码）拼到最前面，造成整张列表错位，
          //    症状就是「打开正常 → 更新歌单后乱了 → 重启 App 又变回来」。
          //    改用「起点 + 本批实际条数 < total」来判定「后面确实还有数据」：
          //    tx 场景 `0 + 1235 < 1235` 为假 ⇒ 这 5 首作为真正的尾页正常落库，不再 park；
          //    wy 那种「单批给不满、后面还有批」的场景 `0 + 1000 < 1550` 为真 ⇒ temp 机制照旧生效。
          if (
            result.list.length < LIST_LOAD_LIMIT &&
            (sourcePage - 1) * result.limit + batchSize < result.total
          ) {
            // 余下的不足一页，存进 temp，等下一页请求时拼到前面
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
  ).catch((err: any) => {
    // 这里是「歌单打开后显示加载失败」的最终落点：把 source/id/页码 + 完整错误（含堆栈）打出来。
    console.error(
      `[歌单详情 ✗] 拉取失败 source=${source} id=${id} page=${page} 上游页=${
        sourcePage + 1
      }：name=${err?.name} message=${err?.message} stack=${err?.stack}`,
      err instanceof Error ? err.message : err
    )
    throw err
  })
}

/**
 * Set list detail basic info before loading (for reload after failure)
 * @param source
 * @param tagId
 * @param sortId
 */
export const setListDetailInfo: typeof songlistActions.setListDetailInfo = (source, id) => {
  // ⚠️ 这里不再调 clearListDetail()：调用方（MusicList.loadList）已经先判过缓存、
  // 未命中才会走到这里，此时列表本来就是脏的；而一旦在「缓存命中」路径上被误调，
  // 会把刚命中的列表清成空数组，页面白屏。2026-09-15 随缓存分支修复一并调整。
  songlistActions.setListDetailInfo(source, id)
}
export const setListDetail: typeof songlistActions.setListDetail = (result, id, page) => {
  const merged = songlistActions.setListDetail(result, id, page)
  // 排序取证②：store 合并（page=1 替换 / 翻页追加 + 按 id 去重）之后的顺序，
  // 就是「详情页接下来要展示的顺序」。与上面的「上游返回」对照即可判断合并有没有动顺序。
  logListHead(
    'store合并',
    merged.list,
    `source=${merged.source} id=${id} page=${page} 本页=${result.list.length} store共=${merged.list.length} total=${merged.total}`
  )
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
  assertQishuiEnabled(source)
  // 与 getListDetailLimit 同口径归一化，否则这里会拿原始 id 建一个空缓存槽，
  // 覆盖不掉下面按归一化 id 存的那份（两条路各拉一遍）
  id = normalizeListDetailId(source, id)
  const listKey = `sdetail__${source}__${id}`
  const pageKey = `sdetail__${source}__${id}__${page}`

  let listCache = cache.get(listKey) as LimitDetailCache
  if (!listCache || isRefresh) {
    cache.set(listKey, (listCache = new Map()))
  }

  let pageCache = listCache.get(pageKey) as DetailPageCache
  if (pageCache) {
    // 命中本地分页缓存 = 根本没有发 HTTP。这个日志用来区分
    // 「打开歌单后压根没请求」和「请求了但失败」——两者现象都是列表不动/报错，但原因完全不同。
    console.log(
      `[歌单详情] 命中本地缓存 source=${source} id=${id} page=${page} 条数=${pageCache.data.list.length}`
    )
    // 排序取证：没发 HTTP，直接吐分页缓存 —— 这一步的内容就是页面上将要显示的那一批
    logListHead(
      '本地分页缓存命中',
      pageCache.data.list,
      `source=${source} id=${id} page=${page}`
    )
    return pageCache.data
  }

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

  id = normalizeListDetailId(source, id)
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

  // ⚠️ 这里是「逐页串行」把整张表拉完，开销 = 页数 × 单次往返：
  // 4639 首 / 30 = 155 页 = 155 次连续 HTTP ≈ 15~45 秒。
  // 只在「确实需要整张表」时调用（推送小爱、收藏落库等）；只为了看列表请用 getListDetail 分页。
  // 旧实现是递归版 loadDetail（深度 155 层的嵌套 promise 链），已改为平铺 while：
  // 行为等价（实测调用次数恰好 = 页数），但栈/内存更友好、出错时栈可读。
  const allList: LX.Music.MusicInfoOnline[] = []
  let page = 1
  let maxPage = 1
  // 逐页拉，直到某页为空或越过 maxPage 为止
  // eslint-disable-next-line no-constant-condition
  while (true) {
    const result = await loadData(page)
    allList.push(...(result.list as LX.Music.MusicInfoOnline[]))
    maxPage = Math.ceil(result.total / result.limit)
    if (!result.list.length || result.list.length < result.limit || page >= maxPage) break
    page++
  }
  return deduplicationList(allList)
}

/**
 * 逐页收集整张歌单，**每页回调一次**，不把整表堆在内存里等最后一次返回。
 *
 * 用途：收藏 / 更新歌单时边拉边落库 —— 这样调用方可以
 *   ① 先建空列表 → ② 每页追加 → ③ 结束再收尾，
 * 界面上立刻有反馈，而不是对着 loading 干等十几秒。
 *
 * 与 getListDetailAll 的区别：那个是「凑齐了再给你」，这个是「边拉边给你」。
 *
 * ⚠️ `onPage` 若返回 Promise，本函数会 **await 它完成** 再拉下一页。
 * 这一点至关重要：落库（addListMusics / overwriteListMusics）都是
 * 「读-改-写」的异步操作，如果调用方用 `void addListMusics(...)` 不 await，
 * 几十页的写入会并发冲进同一个列表互相覆盖，最终只活下来最后几页的数据
 * —— 表现就是「2000 首的歌单更新完只剩 170 首」。**调用方必须 return 这个 Promise。**
 *
 * @param onPage 每页回调（第 1 页起）。可返回 Promise；返回 false 可提前终止拉取。
 * @returns 实际拉取的页数
 */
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
  assertQishuiEnabled(source)
  id = normalizeListDetailId(source, id)
  const listKey = `sdetail__${source}__${id}`
  let listCache = cache.get(listKey) as LimitDetailCache
  if (!listCache || isRefresh) {
    cache.set(listKey, (listCache = new Map()))
  }

  const loadData = async (page: number): Promise<ListDetailInfo> => {
    const pageKey = `sdetail__${source}__${id}__${page}`
    const pageCache = listCache.get(pageKey) as DetailPageCache
    if (pageCache) return pageCache.data
    return getListDetailLimit(source, id, page)
  }

  const startedAt = Date.now()
  let page = 1
  let maxPage = 1
  let total = 0
  // 排序取证：第一页就是整张表（以及写进本地列表的那份副本）的头 10 首
  let head: LX.Music.MusicInfoOnline[] = []
  // eslint-disable-next-line no-constant-condition
  while (true) {
    const result = await loadData(page)
    const list = (result.list ?? []) as LX.Music.MusicInfoOnline[]
    maxPage = Math.ceil(result.total / result.limit)
    total = result.total
    if (!head.length) head = list
    // ⚠️ 必须 await：让调用方把这一页写进列表之后再拉下一页，避免并发写互相覆盖
    if (list.length && (await onPage(list, page, result.total)) === false) break
    if (!list.length || list.length < result.limit || page >= maxPage) break
    page++
  }
  const stat = { pages: page, total, costMs: Date.now() - startedAt }
  // 排序取证③：逐页拉取（收藏 / 更新歌单的写入来源）走完，打印头 10 首 + 页数/耗时
  logListHead(
    '逐页拉取完成',
    head,
    `source=${source} id=${id} pages=${stat.pages} total=${stat.total} costMs=${stat.costMs} isRefresh=${isRefresh}`
  )
  return stat
}

export const clearListDetailCache = (source: LX.OnlineSource, id: string) => {
  // 与读写两侧同口径归一化，否则用原始 id 来清会扑空（清不掉真正在用的那份缓存）
  id = normalizeListDetailId(source, id)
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
