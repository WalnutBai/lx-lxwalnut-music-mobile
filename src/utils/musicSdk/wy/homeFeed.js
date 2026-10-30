// src/utils/musicSdk/wy/homeFeed.js
// 网易云首页推荐流的四个匿名取数封装。
// 对齐下游 `xktmusic` 的 `data/online/HomeFeedService.kt`：
//   - 新歌速递  HomeFeedService.kt:366-379  GET /api/personalized/newsong?limit=8
//   - 热门歌手  HomeFeedService.kt:481-522  GET /api/artist/top?limit=24&offset=0&total=true&type=1
//   - MV 精选   HomeFeedService.kt:722-748  GET /api/mv/first?limit=8
//   - 新专辑    OnlineSearchService.kt:1557-1590 weapi /album/new（Cookie），此处另给匿名兜底
//
// 三条实测事实（2026-10-30 本机匿名直连，无 Cookie）：
//   1) newsong / mv/first / discovery/newAlbum 三个 GET 均 200 有数据；
//   2) artist/top 少了 `total=true&type=1` 会返回 {"code":400,"message":"参数错误"} —— 这两个参数不是可选装饰；
//   3) 热门歌手的条目在 `artists` 字段，**不是** `list`（下游 HomeFeedService.kt:474 也专门记了这条坑）。
//
// 全部走 `api/` 明文 GET，不需要 weapi/eapi 加密、不需要登录 Cookie、不消耗账号风控额度。

import { httpFetch } from '../../request'
import { log } from '@/utils/log'
import musicDetailApi from './musicDetail'
import extended from './extended'

const BROWSER_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'

const anonymousGet = async (path, params = {}) => {
  const searchParams = Object.entries(params)
    .filter(([, value]) => value !== undefined && value !== null && value !== '')
    .map(([key, value]) => `${encodeURIComponent(key)}=${encodeURIComponent(value)}`)
    .join('&')
  const url = `https://music.163.com${path}${searchParams ? `?${searchParams}` : ''}`
  const { body, statusCode } = await httpFetch(url, {
    method: 'get',
    headers: {
      'User-Agent': BROWSER_UA,
      Referer: 'https://music.163.com/',
      origin: 'https://music.163.com',
    },
  }).promise
  if (statusCode !== 200) throw new Error(`获取失败（HTTP ${statusCode}）`)
  // 明文 api 接口的失败码是 400/301 之类，不是 200
  if (body?.code != null && body.code !== 200) {
    throw new Error(body?.message || `获取失败（code ${body.code}）`)
  }
  return body
}

const toHttps = (url) => (typeof url === 'string' ? url.replace(/^http:\/\//, 'https://') : '')

export default {
  /**
   * 新歌速递（匿名）。
   * 下游：`HomeFeedService.kt:366-379`，解析 `result[].song`，song 是标准 track JSON。
   * @param {number} limit 条数，下游固定 8
   * @returns {Promise<{source: string, list: Array}>} list 为 lx-x 标准音乐对象（含 songmid/name/singer/meta/types 等）
   */
  async getNewSongs(limit = 8) {
    const startedAt = Date.now()
    try {
      const body = await anonymousGet('/api/personalized/newsong', { limit })
      const songs = (Array.isArray(body?.result) ? body.result : [])
        .map((item) => item?.song)
        .filter((song) => song && song.id)
      if (!songs.length) return { source: 'wy', list: [] }
      const privileges = songs.map((song) => song.privilege).filter(Boolean)
      const list = await musicDetailApi.filterList({
        songs,
        privileges: privileges.length ? privileges : undefined,
      })
      return { source: 'wy', list }
    } catch (error) {
      log.error(
        `SEARCH home_newsong_load_failed source=wy stage=api_request limit=${limit} reason=${error?.message || error} elapsed=${Date.now() - startedAt}ms`
      )
      throw error
    }
  },

  /**
   * 热门歌手（匿名）。
   * 下游：`HomeFeedService.kt:481-522`，条目在 `body.artists`。
   * @param {number} limit 条数，下游 `artistFetchLimit` = 24
   * @param {number} offset 偏移
   * @returns {Promise<{source: string, list: Array}>} list: { source, id, name, coverUrl }
   */
  async getTopArtists(limit = 24, offset = 0) {
    const startedAt = Date.now()
    try {
      const body = await anonymousGet('/api/artist/top', {
        limit,
        offset,
        total: true,
        type: 1,
      })
      const artists = Array.isArray(body?.artists) ? body.artists : []
      const list = artists
        .map((item) => {
          const id = item?.id != null ? String(item.id) : ''
          const name = item?.name || ''
          if (!id || !name) return null
          return {
            source: 'wy',
            id,
            name,
            coverUrl: toHttps(item.picUrl || item.img1v1Url),
          }
        })
        .filter(Boolean)
      return { source: 'wy', list }
    } catch (error) {
      log.error(
        `SEARCH home_artist_top_load_failed source=wy stage=api_request limit=${limit} reason=${error?.message || error} elapsed=${Date.now() - startedAt}ms`
      )
      throw error
    }
  },

  /**
   * MV 精选（匿名）。下游只有网易排这个区（`HomeFeedService.kt:23` 的注释：tx 新歌条目 mv 全空、kg MV 弱）。
   * 下游：`HomeFeedService.kt:722-748`，条目在 `body.data`。
   * @param {number} limit 条数，下游固定 8
   * @returns {Promise<{source: string, list: Array}>} list: { source, id, name, artist, coverUrl, playCount, duration, webUrl }
   */
  async getMvFirst(limit = 8) {
    const startedAt = Date.now()
    try {
      const body = await anonymousGet('/api/mv/first', { limit })
      const mvs = Array.isArray(body?.data) ? body.data : []
      const list = mvs
        .map((item) => {
          const id = item?.id != null ? String(item.id) : ''
          const name = item?.name || ''
          if (!id || !name) return null
          return {
            source: 'wy',
            id,
            name,
            artist: item.artistName || '',
            coverUrl: toHttps(item.cover),
            playCount: Number(item.playCount) || 0,
            duration: Number(item.duration) || 0,
            webUrl: `https://music.163.com/mv?id=${id}`,
          }
        })
        .filter(Boolean)
      return { source: 'wy', list }
    } catch (error) {
      log.error(
        `SEARCH home_mv_first_load_failed source=wy stage=api_request limit=${limit} reason=${error?.message || error} elapsed=${Date.now() - startedAt}ms`
      )
      throw error
    }
  },

  /**
   * 新专辑。
   * 有 Cookie：走 `weapi/album/new`（`extended.js:154 getNewAlbums`，与下游 `OnlineSearchService.kt:1557`
   * 同源同接口，下游注释自己写着「lx-x wy/extended getNewAlbums 同源」），返回 `albums[]`。
   * 无 Cookie：走匿名 `api/discovery/newAlbum`（2026-10-30 实测 200 有数据），字段与 weapi 版同名。
   * @param {number} limit 条数（下游 UI 显示 8 张）
   * @param {number} offset 偏移
   * @returns {Promise<{source: string, list: Array}>} list: { source, id, name, artist, coverUrl, publishTime }
   */
  async getNewAlbums(limit = 8, offset = 0) {
    const startedAt = Date.now()
    const mapAlbums = (albums) =>
      (Array.isArray(albums) ? albums : [])
        .map((item) => {
          const id = item?.id != null ? String(item.id) : ''
          const name = item?.name || ''
          if (!id || name === '0' || !name) return null
          return {
            source: 'wy',
            id,
            name,
            artist: item?.artist?.name || '',
            coverUrl: toHttps(item.picUrl || item.blurPicUrl),
            publishTime: Number(item.publishTime) || 0,
          }
        })
        .filter(Boolean)

    try {
      const body = await extended.getNewAlbums(limit, offset)
      const list = mapAlbums(body?.list)
      if (list.length) return { source: 'wy', list }
      throw new Error('empty albums')
    } catch (error) {
      // 未登录（extended.getNewAlbums 会直接抛「未设置网易云 Cookie」）或接口空结果：退回匿名接口
      try {
        const body = await anonymousGet('/api/discovery/newAlbum', { limit, offset })
        return { source: 'wy', list: mapAlbums(body?.albums) }
      } catch (fallbackError) {
        log.error(
          `SEARCH home_new_albums_load_failed source=wy stage=api_request limit=${limit} reason=${fallbackError?.message || fallbackError} first_reason=${error?.message || error} elapsed=${Date.now() - startedAt}ms`
        )
        throw fallbackError
      }
    }
  },
}
