// src/utils/musicSdk/tx/homeFeed.js
//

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

const singerCover = (item) => {
  const pic = typeof item?.singer_pic === 'string' ? item.singer_pic.trim() : ''
  if (pic) return pic.replace(/^http:\/\//, 'https://')
  const mid = item?.singer_mid || ''
  return mid ? `https://y.qq.com/music/photo_new/T001R300x300M000${mid}.jpg` : ''
}

export default {
  async getTopArtists(limit = 24) {
    const startedAt = Date.now()
    try {
      const data = await anonymousCgi(
        'singer',
        'music.musichallSinger.SingerList',
        'GetSingerList',
        {
          hastag: 0,
          area: -100,
          sex: -100,
          genre: -100,
        }
      )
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

  async getRecommendPlaylists(limit = 6) {
    const startedAt = Date.now()
    try {
      const data = await anonymousCgi(
        'req_0',
        'music.recommend.RecommendFeed',
        'get_recommend_feed',
        {
          direction: 0,
          page: 1,
          s_num: 0,
          v_cache: [],
        }
      )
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
