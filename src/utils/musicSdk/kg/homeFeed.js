// src/utils/musicSdk/kg/homeFeed.js
//
//

import { httpFetch } from '../../request'
import { signatureParams } from './util'
import { stringMd5 } from 'react-native-quick-md5'
import { signAndroidParams, getDeviceInfo, buildHeaders, SIGN_SALT } from './utils/shared'
import topCard, { transformSongList } from './topCard'
import settingState from '@/store/setting/state'
import { log } from '@/utils/log'

const BROWSER_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'

const signingQuery = (clienttime, extraParams) => {
  const device = getDeviceInfo()
  const params = {
    dfid: device.dfid || '-',
    mid: device.mid || 'undefined',
    uuid: '-',
    appid: '1005',
    clientver: '20489',
    clienttime: String(clienttime),
    ...extraParams,
  }
  /*
    Do not sign token/userid for this endpoint: the server answers
    "请先登录" when they are present. Device ids plus the cookie header are
    enough (verified against the live API).
  */
  const pairs = Object.keys(params)
    .sort()
    .map((key) => [key, params[key]])
  return {
    params,
    signature: signatureParams(pairs.map(([key, value]) => `${key}=${value}`).join('&')),
    query: pairs.map(([key, value]) => `${key}=${encodeURIComponent(value)}`).join('&'),
  }
}

const singerCover = (item) => {
  const frame = item?.dycover?.first_frame_image
  const raw = typeof frame === 'string' && frame.trim() ? frame.trim() : item?.imgurl || ''
  return raw.replace('{size}', '240').replace(/^http:\/\//, 'https://')
}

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

const toCard = (label, songs) => {
  const list = (songs || []).filter(Boolean)
  if (!list.length) return null
  return { label, songs: list, coverUrl: list[0]?.img || list[0]?.meta?.picUrl || '' }
}

const normalizeAudioId = (items) =>
  (items || []).map((item) => ({
    ...item,
    audio_id: item?.audio_id || item?.album_audio_id || item?.mixsongid || item?.songid || 0,
  }))

export default {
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

    await settle('专属好歌', async () => toCard('专属好歌', await topCard.getCardSongs(1)))

    await settle('风格推荐', async () => {
      const raw = await kugouRecommend('/everydayrec.service/everyday_style_recommend', {
        extraParams: { tagids: '' },
        platform: 'ios',
      })
      return toCard('风格推荐', await transformSongList(normalizeAudioId(raw)))
    })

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
      log.error(`SEARCH home_kg_cards_all_failed source=kg elapsed=${Date.now() - startedAt}ms`)
    }
    return cards
  },

  async getGuessSongs(count = 1) {
    const startedAt = Date.now()
    try {
      const seen = new Map()
      for (let i = 0; i < 3 && seen.size < count; i++) {
        const raw = await kugouRecommend('/v2/personal_recommend', {
          dataMap: fmData(),
          platform: 'ios',
          router: KUGOU_ROUTER_FM,
        })
        raw.forEach((item) => {
          if (item?.hash) seen.set(item.hash, item)
        })
      }
      const list = await transformSongList(normalizeAudioId([...seen.values()]))
      return list.slice(0, count)
    } catch (error) {
      log.error(
        `SEARCH home_kg_guess_load_failed source=kg count=${count} reason=${error?.message || error} elapsed=${Date.now() - startedAt}ms`
      )
      return []
    }
  },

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
          /*
            The signature covers token/userid, so the server also needs the
            matching cookie. Without it the endpoint answers "签名错误".
          */
          Cookie: settingState.setting['common.kg_cookie'] || `mid=${params.mid}`,
        },
      }).promise
      if (statusCode !== 200) throw new Error(`获取失败（HTTP ${statusCode}）`)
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
