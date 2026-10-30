// src/utils/musicSdk/kg/homeFeed.js
// 酷狗首页推荐流取数（匿名 + 安卓签名）。
// 对齐下游 `xktmusic` 的 `data/online/HomeFeedService.kt:527-556`：`gateway.kugou.com/ocean/v6/singer/list`。
//
// 签名不是自造的，直接用本仓已有的 `kg/util.js:35-42 signatureParams` —— 它的盐
// `OIlwieks28dk2k092lksi2UIkp`（`kg/util.js:36`）与下游 `kugouSignSalt`（`HomeFeedService.kt:83`）**逐字符相同**，
// 算法同样是 `md5(盐 + 按 key 排序的 k=v 拼接 + body + 盐)`。所以这一条不需要新增任何签名链路。
//
// 实测（2026-10-30 本机匿名直连，PowerShell 用同一算法现算签名，无 Cookie、无任何凭证）：
//   HTTP 200 / status=1 / `data.info` **28 组** / 第 0 组 `singer` **24 条**（= hotsize:24 生效）
//   条目字段：singername / singerid / imgurl / dycover / songcount / albumcount / mvcount …
//   `imgurl` 形如 `http://singerimg.kugou.com/uploadpic/softhead/{size}/…jpg` —— {size} 需替换，且是 http。

import { httpFetch } from '../../request'
import { signatureParams } from './util'
import { stringMd5 } from 'react-native-quick-md5'
import { signAndroidParams, getDeviceInfo, buildHeaders, SIGN_SALT } from './utils/shared'
import topCard, { transformSongList } from './topCard'
import { log } from '@/utils/log'

const BROWSER_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'

/** `dfid` / `mid` / `uuid` 取下游同款占位值：匿名可用，已实测，不要改成设备真实值（未验证）。 */
const signingQuery = (clienttime, extraParams) => {
  const params = {
    dfid: '-',
    mid: 'undefined',
    uuid: '-',
    appid: '1005',
    clientver: '20489',
    clienttime: String(clienttime),
    ...extraParams,
  }
  const pairs = Object.keys(params).sort().map((key) => [key, params[key]])
  return {
    params,
    // 签名用**未编码**的 k=v（与下游 `toSortedMap().joinToString("")` 等价：排序后拼接）
    signature: signatureParams(pairs.map(([key, value]) => `${key}=${value}`).join('&')),
    query: pairs.map(([key, value]) => `${key}=${encodeURIComponent(value)}`).join('&'),
  }
}

const singerCover = (item) => {
  const frame = item?.dycover?.first_frame_image
  const raw = typeof frame === 'string' && frame.trim() ? frame.trim() : item?.imgurl || ''
  return raw.replace('{size}', '240').replace(/^http:\/\//, 'https://')
}

/** 酷狗推荐网关通用调用：POST + 安卓签名（盐+排序参数+body+盐）+ 可选 `x-router`。下游 `loadKugouExtraCards` 同款。 */
const kugouRecommend = async (path, { dataMap = {}, extraParams = {}, platform, router } = {}) => {
  const device = getDeviceInfo()
  const clienttimeMs = Date.now()
  const body = { ...dataMap, key: stringMd5(`1005${SIGN_SALT}20489${clienttimeMs}`) }
  const bodyStr = JSON.stringify(body)
  const paramsMap = {
    dfid: device.dfid || '-',
    mid: device.mid || 'undefined',
    uuid: '-',
    appid: '1005',
    clientver: '20489',
    clienttime: String(Math.floor(clienttimeMs / 1000)),
    ...extraParams,
  }
  if (platform) paramsMap.platform = platform
  const signature = signAndroidParams(paramsMap, bodyStr)
  const query = Object.keys(paramsMap)
    .map((key) => `${key}=${encodeURIComponent(paramsMap[key])}`)
    .join('&')
  const headers = {
    ...buildHeaders(),
    'Content-Type': 'application/json',
    dfid: paramsMap.dfid,
    mid: paramsMap.mid,
    clienttime: paramsMap.clienttime,
    Cookie: `mid=${paramsMap.mid}`,
  }
  if (router) headers['x-router'] = router
  const { body: resp, statusCode } = await httpFetch(
    `https://gateway.kugou.com${path}?${query}&signature=${signature}`,
    { method: 'POST', headers, body }
  ).promise
  if (statusCode !== 200) throw new Error(`获取失败（HTTP ${statusCode}）`)
  if (resp?.status !== 1 && resp?.error_code !== 0) {
    throw new Error(resp?.error || `获取失败（error_code ${resp?.error_code}）`)
  }
  const data = resp?.data
  if (Array.isArray(data?.song_list)) return data.song_list
  if (Array.isArray(data)) return data
  return []
}

/** 猜你喜欢（私人 FM）请求体。下游 `kugouFmData` 同款。 */
const KUGOU_FAKE_FM = 'ca981cfc583a4c37f28d2d49000013c16a0a'
const KUGOU_ROUTER_FM = 'persnfm.service.kugou.com'
const KUGOU_ROUTER_AI = 'songlistairec.kugou.com'

const fmData = () => ({
  appid: 1005,
  clientver: 20489,
  clienttime: Date.now(),
  mid: 'undefined',
  platform: 'ios',
  area_code: 1,
  action: 'play',
  recommend_source_locked: 0,
  song_pool_id: 0,
  callerid: 0,
  m_type: 1,
  remain_songcnt: 0,
  is_overplay: 0,
  mode: 'normal',
  fakem: KUGOU_FAKE_FM,
})

/** AI 相似推荐请求体：种子是种子的 `album_audio_id`。下游 `kugouAiData` 同款。 */
const aiData = (seedAudioId) => ({
  appid: 1005,
  clientver: 20489,
  clienttime: Date.now(),
  userid: 0,
  platform: 'ios',
  mid: 'undefined',
  area_code: 1,
  client_playlist: [],
  source_type: 2,
  playlist_ver: 2,
  recommend_source: [{ ID: seedAudioId }],
})

/** 卡片：label + 可播队列 + 封面（封面取首曲，与下游 `HomeFeedCard` 一致）。 */
const toCard = (label, songs) => {
  const list = (songs || []).filter(Boolean)
  if (!list.length) return null
  return { label, songs: list, coverUrl: list[0]?.img || list[0]?.meta?.picUrl || '' }
}

/**
 * 部分推荐接口只给 `songid` / `mixsongid` / `album_audio_id`，而 `topCard.js` 的 `transformSong`
 * 只读 `audio_id`（`topCard.js:38`）——不归一就会产出 `songmid:'0'` 的不可播条目。
 * 实测 `/v2/personal_recommend` 的条目确实没有 `audio_id`（2026-10-30 抓包核对）。
 */
const normalizeAudioId = (items) =>
  (items || []).map((item) => ({
    ...item,
    audio_id: item?.audio_id || item?.album_audio_id || item?.mixsongid || item?.songid || 0,
  }))

export default {
  /**
   * 酷狗首页「第一排补充卡」：猜你喜欢 / 专属好歌 / 风格推荐 / 相似推荐。
   * 下游：`HomeFeedService.kt` 的 `loadKugouExtraCards`（`:580-627` 一带）。
   * 单张卡失败只丢该卡（下游 runCatching 同义），不抛给调用方。
   * @param {string} [seedAudioId] 相似推荐的种子（`album_audio_id`）；空则不出「相似推荐」卡
   * @returns {Promise<Array<{label: string, songs: Array, coverUrl: string}>>}
   */
  async getRecommendCards(seedAudioId = '') {
    const startedAt = Date.now()
    const cards = []
    const settle = async (label, run) => {
      try {
        const card = await run()
        if (card) cards.push(card)
      } catch (error) {
        log.error(
          `SEARCH home_kg_card_load_failed source=kg card=${label} reason=${error?.message || error}`
        )
      }
    }

    // 猜你喜欢：连拉 3 次、按 hash 去重（下游同）
    await settle('猜你喜欢', async () => {
      const seen = new Map()
      for (let i = 0; i < 3; i++) {
        const raw = await kugouRecommend('/v2/personal_recommend', {
          dataMap: fmData(),
          platform: 'ios',
          router: KUGOU_ROUTER_FM,
        })
        raw.forEach((item) => {
          if (item?.hash) seen.set(item.hash, item)
        })
      }
      return toCard('猜你喜欢', await transformSongList(normalizeAudioId([...seen.values()])))
    })

    // 专属好歌：复用既有 topCard（`single_card_recommend` card_id=1，`kg/topCard.js`）
    await settle('专属好歌', async () => toCard('专属好歌', await topCard.getCardSongs(1)))

    // 风格推荐
    await settle('风格推荐', async () => {
      const raw = await kugouRecommend('/everydayrec.service/everyday_style_recommend', {
        extraParams: { tagids: '' },
        platform: 'ios',
      })
      return toCard('风格推荐', await transformSongList(normalizeAudioId(raw)))
    })

    // 相似推荐：必须有种子
    if (seedAudioId) {
      await settle('相似推荐', async () => {
        const raw = await kugouRecommend('/recommend', {
          dataMap: aiData(seedAudioId),
          router: KUGOU_ROUTER_AI,
        })
        return toCard('相似推荐', await transformSongList(normalizeAudioId(raw)))
      })
    }

    if (!cards.length) {
      log.error(
        `SEARCH home_kg_cards_all_failed source=kg elapsed=${Date.now() - startedAt}ms`
      )
    }
    return cards
  },

  /**
   * 热门歌手（匿名 + 安卓签名）。条目在 `data.info[].singer[]`（多组，按顺序取满为止）。
   * 下游：`HomeFeedService.kt:527-556`，`hotsize` 即条数。
   * @param {number} limit 条数，下游 `artistFetchLimit` = 24
   * @returns {Promise<{source: string, list: Array}>} list: { source, id, name, coverUrl }
   */
  async getTopArtists(limit = 24) {
    const startedAt = Date.now()
    try {
      const clienttime = Math.floor(Date.now() / 1000)
      const { params, signature, query } = signingQuery(clienttime, {
        hotsize: String(limit),
        musician: '0',
        sextype: '0',
        showtype: '2',
        type: '0',
      })
      const url = `https://gateway.kugou.com/ocean/v6/singer/list?${query}&signature=${signature}`
      const { body, statusCode } = await httpFetch(url, {
        method: 'get',
        headers: {
          'User-Agent': BROWSER_UA,
          dfid: params.dfid,
          mid: params.mid,
          clienttime: String(clienttime),
        },
      }).promise
      if (statusCode !== 200) throw new Error(`获取失败（HTTP ${statusCode}）`)
      // 酷狗这个接口不返回 code，用 status / error_code 判
      if (body?.status !== 1 && body?.error_code !== 0) {
        throw new Error(body?.error || `获取失败（error_code ${body?.error_code}）`)
      }
      const groups = Array.isArray(body?.data?.info) ? body.data.info : []
      const list = []
      for (const group of groups) {
        const singers = Array.isArray(group?.singer) ? group.singer : []
        for (const item of singers) {
          const id = item?.singerid != null ? String(item.singerid) : ''
          const name = item?.singername || ''
          if (!id || !name || id === '0') continue
          list.push({ source: 'kg', id, name, coverUrl: singerCover(item) })
          if (list.length >= limit) break
        }
        if (list.length >= limit) break
      }
      return { source: 'kg', list }
    } catch (error) {
      log.error(
        `SEARCH home_artist_top_load_failed source=kg stage=api_request limit=${limit} reason=${error?.message || error} elapsed=${Date.now() - startedAt}ms`
      )
      throw error
    }
  },
}
