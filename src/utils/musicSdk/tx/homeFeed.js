// src/utils/musicSdk/tx/homeFeed.js
// QQ 音乐首页推荐流的取数封装（匿名，无需登录 Cookie）。
// 对齐下游 `xktmusic`：`data/online/HomeFeedService.kt:506-522`（`music.musichallSinger.SingerList` / `GetSingerList`）。
// 新歌速递 tx 侧已存在，不在此重复：`tx/dailyRec.js:744 getRecommendNewsong()`（`newsong.NewSongServer`）。
//
// 三条实测事实（2026-10-30 本机匿名直连，执行 1 次）：
//   1) `musicu.fcg` + 该 payload 返回 HTTP 200 / code=0，`singer.data.hotlist` **200 条**；
//   2) `hotlist[]` 的 `singer_pic` **全部为空**（200 条里 0 条有图）——封面必须走
//      `https://y.qq.com/music/photo_new/T001R300x300M000<mid>.jpg` 兜底（实测 200 / image/jpeg / 29,184B）。
//      下游也踩过同一条，兜底写在 `HomeFeedService.kt:519-521`；
//   3) `area_id` 分布 0:80 / 1:85 / 2:23 / 3:12，即 `area:-100` 是「全部地区」聚合池。

import { httpFetch } from '../../request'
import { log } from '@/utils/log'

const BROWSER_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'

const COMM = { uin: 0, ct: 20, cv: 1859 }

const buildCgiUrl = (payload) =>
  'https://u.y.qq.com/cgi-bin/musicu.fcg?loginUin=0&hostUin=0&format=json&inCharset=utf-8' +
  '&outCharset=utf-8&notice=0&platform=yqq.json&needNewCode=0' +
  `&data=${encodeURIComponent(JSON.stringify(payload))}`

const anonymousCgi = async (key, module, method, param = {}) => {
  const payload = { comm: COMM, [key]: { module, method, param } }
  const { body, statusCode } = await httpFetch(buildCgiUrl(payload), {
    method: 'get',
    headers: {
      'User-Agent': BROWSER_UA,
      Referer: 'https://y.qq.com/',
    },
  }).promise
  if (statusCode !== 200) throw new Error(`获取失败（HTTP ${statusCode}）`)
  if (body?.code === 1000) throw new Error('QQ音乐登录状态已过期')
  if (body?.code !== 0) throw new Error(`获取失败（code ${body?.code}）`)
  const node = body[key]
  if (node?.code !== 0) throw new Error(`获取失败（${key} code ${node?.code}）`)
  return node?.data || {}
}

/** `singer_pic` 实测恒空，统一用 mid 拼 T001 兜底图。 */
const singerCover = (item) => {
  const pic = typeof item?.singer_pic === 'string' ? item.singer_pic.trim() : ''
  if (pic) return pic.replace(/^http:\/\//, 'https://')
  const mid = item?.singer_mid || ''
  return mid ? `https://y.qq.com/music/photo_new/T001R300x300M000${mid}.jpg` : ''
}

export default {
  /**
   * 热门歌手（匿名）。条目在 `singer.data.hotlist`。
   * @param {number} limit 条数，下游 `artistFetchLimit` = 24
   * @returns {Promise<{source: string, list: Array}>} list: { source, id, name, coverUrl }
   */
  async getTopArtists(limit = 24) {
    const startedAt = Date.now()
    try {
      // area:-100 = 全部地区（实测返回 200 条聚合池），下游同款参数
      const data = await anonymousCgi('singer', 'music.musichallSinger.SingerList', 'GetSingerList', {
        hastag: 0,
        area: -100,
        sex: -100,
        genre: -100,
      })
      const hotlist = Array.isArray(data?.hotlist) ? data.hotlist : []
      const list = hotlist
        .map((item) => {
          const mid = item?.singer_mid || ''
          const id = mid || (item?.singer_id != null ? String(item.singer_id) : '')
          const name = item?.singer_name || ''
          if (!id || !name) return null
          return {
            source: 'tx',
            id,
            name,
            coverUrl: singerCover(item),
            // mid 是 tx 各处接口的通用句柄（歌手详情/取流都用它），单独留出来省一次反查
            mid,
          }
        })
        .filter(Boolean)
        .slice(0, limit)
      return { source: 'tx', list }
    } catch (error) {
      log.error(
        `SEARCH home_artist_top_load_failed source=tx stage=api_request limit=${limit} reason=${error?.message || error} elapsed=${Date.now() - startedAt}ms`
      )
      throw error
    }
  },

  /**
   * 首页推荐流里的歌单卡（type=500）。下游 `HomeFeedService.kt:163-170` 把它合并进「推荐歌单」区。
   * 数据源是匿名 `get_recommend_feed`（与歌曲同一次请求的响应即可解析，这里单独发一次以便复用）。
   *
   * 实测（2026-10-30，匿名直连，code=0/req_0.code=0）：响应里 type=500 的卡很多，
   * 字段为 `id` / `title` / `cover` / `scheme` / `miscellany`；样例：
   *   id=211111 title=百万收藏 cover=https://y.gtimg.cn/...jpg
   *   id=0      title=每日30首 miscellany.dirid=202（这一张没有歌单 id，只能靠 dirid）
   * 所以 `id` 优先取 `card.id`，为 0 时退 `miscellany.dirid`；`cnt` 实测恒 0，不可用作歌曲数。
   *
   * @param {number} limit 张数
   * @returns {Promise<{source: string, list: Array<{source: string, id: string, name: string, coverUrl: string, dirId?: string}>}>}
   */
  async getRecommendPlaylists(limit = 6) {
    const startedAt = Date.now()
    try {
      const data = await anonymousCgi('req_0', 'music.recommend.RecommendFeed', 'get_recommend_feed', {
        direction: 0,
        page: 1,
        s_num: 0,
        v_cache: [],
      })
      const shelves = Array.isArray(data?.v_shelf) ? data.v_shelf : []
      const seen = new Set()
      const list = []
      for (const shelf of shelves) {
        const niches = Array.isArray(shelf?.v_niche) ? shelf.v_niche : []
        for (const niche of niches) {
          const cards = Array.isArray(niche?.v_card) ? niche.v_card : []
          for (const card of cards) {
            if (Number(card?.type) !== 500) continue
            const dirId = card?.miscellany?.dirid ? String(card.miscellany.dirid) : ''
            const id = card?.id && String(card.id) !== '0' ? String(card.id) : dirId
            const name = card?.title || ''
            if (!id || !name || seen.has(id)) continue
            seen.add(id)
            list.push({
              source: 'tx',
              id,
              name,
              coverUrl: typeof card.cover === 'string' ? card.cover : '',
              ...(dirId ? { dirId } : {}),
            })
            if (list.length >= limit) return { source: 'tx', list }
          }
        }
      }
      return { source: 'tx', list }
    } catch (error) {
      log.error(
        `SEARCH home_recommend_playlists_load_failed source=tx stage=api_request limit=${limit} reason=${error?.message || error} elapsed=${Date.now() - startedAt}ms`
      )
      throw error
    }
  },
}
