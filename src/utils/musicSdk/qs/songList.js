import { httpFetch } from '../../request'
import { formatPlayTime, decodeName } from '../../index'
import { assertQishuiEnabled } from '@/core/qishui'
import { buildCoverUrl } from './util'
const PLAYLIST_ID_REG = /(?:playlist_id=|\/playlist\/)(\d+)/
const PLAYLIST_SHORT_REG = /qishui\.douyin\.com\/s\/\w+/
const PLAYLIST_ID_ONLY_REG = /^\d+$/

const API_BASE = 'https://api.qishui.com/luna/pc/playlist/detail'
const SEARCH_PAGE_SIZE = 20
const ANDROID_SEARCH_UA =
  'com.luna.music/100198030 (Linux; U; Android 15; zh_CN_#Hans; ABR-AL80; Build/V417IR;tt-ok/3.12.13.19)'
const ANDROID_SEARCH_PARAMS = {
  device_platform: 'android',
  os: 'android',
  ssmix: 'a',
  cdid: '46556f98-1720-4248-83da-62b74b60b46a',
  channel: 'xiaomi_8478_64',
  app_name: 'luna',
  version_code: '100198030',
  version_name: '19.8.0',
  manifest_version_code: '100198030',
  update_version_code: '100198030',
  resolution: '1080*1920',
  dpi: '480',
  device_type: 'ABR-AL80',
  device_brand: 'HUAWEI',
  language: 'zh',
  os_api: '35',
  os_version: '15',
  ac: 'wifi',
  device_model: 'ABR-AL80',
  save_power: '0',
  font_size: '1.00',
  luna_first_launch_apk_type: 'normal_apk',
  diversion_channel_name: 'xiaomi_8478_64',
  is_car_play: '0',
  battery: '0.99',
  network_speed: '10156',
  hybrid_version_code: '100198030',
  tz_name: 'Asia/Shanghai',
  tz_offset: '28800',
  luna_register_time: '1784311292',
  package: 'com.luna.music',
  charge: '0',
  luna_apk_type: 'normal_apk',
  output_device_type: 'Phone',
  volume: '1.00',
  brightness: '0.08',
  need_personal_recommend: '1',
  is_teen_mode: '0',
  sim_region: 'cn',
  android_device_type: 'default',
  iid: '2204957404569386',
  device_id: '2204957404565290',
}

export default {
  search,
  limit_list: 100,
  limit_song: 100000,
  successCode: 0,
  sortList: [
    {
      name: '推荐',
      tid: 'recommend',
      id: 'recommend',
    },
  ],

  async handleParseId(link, retryNum = 0) {
    assertQishuiEnabled('qs')
    if (retryNum > 2) throw new Error('link try max num')

    const requestObj = httpFetch(link, { method: 'get' })
    const { url, statusCode } = await requestObj.promise
    if (statusCode > 400) return this.handleParseId(link, ++retryNum)
    return url
  },

  async getListId(id) {
    assertQishuiEnabled('qs')
    if (PLAYLIST_SHORT_REG.test(id)) {
      id = await this.handleParseId(id)
    }
    if (PLAYLIST_ID_ONLY_REG.test(id)) return id

    const match = id.match(PLAYLIST_ID_REG)
    if (match) return match[1]

    throw new Error('无法识别的汽水音乐歌单链接')
  },

  async getListDetail(rawId, page = 1, tryNum = 0) {
    assertQishuiEnabled('qs')
    console.log('[qs/songList] getListDetail 被调用, rawId:', rawId, 'tryNum:', tryNum)
    if (tryNum > 2) return Promise.reject(new Error('try max num'))

    const id = await this.getListId(rawId)
    console.log('[qs/songList] 解析后的歌单 ID:', id)

    const allSongs = []
    let cursor = ''
    let hasMore = true
    let info = {}
    let total = 0

    do {
      const url = `${API_BASE}?playlist_id=${encodeURIComponent(id)}&cursor=${encodeURIComponent(cursor)}&count=100&aid=386088&device_platform=web&channel=pc_web`
      console.log('[qs/songList] 请求歌单详情:', url.substring(0, 150))
      const requestObj = httpFetch(url, {
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36',
          Referer: 'https://www.qishui.com/',
        },
      })

      const { statusCode, body } = await requestObj.promise
      console.log(
        '[qs/songList] 响应 status:',
        statusCode,
        'tracks:',
        body?.media_resources?.length ?? 0
      )
      console.log('[qs/songList] body keys:', Object.keys(body || {}))
      if (statusCode !== 200 || !body) {
        console.error('[qs/songList] 请求失败，重试...')
        return this.getListDetail(rawId, page, ++tryNum)
      }

      const playlist = body.playlist || {}
      console.log(
        '[qs/songList] playlist title:',
        playlist.title,
        'count_tracks:',
        playlist.count_tracks
      )
      if (!info.name && playlist) {
        info = {
          name: decodeName(playlist.title || ''),
          // ⚠️ 详情接口的 playlist 没有 cover 字段（历史写法 playlist.cover?.url 恒为空串 →
          // 歌单详情页封面永远显示占位图）。真实字段是 url_cover = {urls,uri,template_prefix}，
          // 与搜索结果同一结构，统一走 buildCoverUrl。2026-09-17 定位。
          img: buildCoverUrl(playlist.url_cover),
          desc: decodeName(playlist.description || ''),
          author: playlist.owner?.nickname || '',
          play_count: '',
          userId: playlist.owner?.id || '',
        }
      }
      total = playlist.count_tracks || total

      const resources = body.media_resources || []
      console.log('[qs/songList] media_resources 数量:', resources.length)
      let trackCount = 0
      resources.forEach((item) => {
        if (item.type !== 'track') return
        const track = item.entity?.track_wrapper?.track
        if (!track) return

        const artists = track.artists || []
        const singer = artists.map((a) => a.name).join('、')
        // 歌曲封面：同一份 buildCoverUrl（原内联拼法与 util 完全重复，已收敛）
        const img = buildCoverUrl(track.album?.url_cover)

        allSongs.push({
          singer: decodeName(singer),
          name: decodeName(track.name),
          albumName: decodeName(track.album?.name || ''),
          albumId: track.album?.id || '',
          source: 'qs',
          interval: formatPlayTime(Math.floor((track.duration || 0) / 1000)),
          songId: track.id,
          songmid: track.id,
          img,
          lrc: null,
          otherSource: null,
          types: [
            { type: '128k', size: '' },
            { type: '320k', size: '' },
          ],
          _types: {
            '128k': {},
            '320k': {},
          },
          typeUrl: {},
          vid: '',
        })
        trackCount++
      })
      console.log('[qs/songList] 本页解析到歌曲:', trackCount, '首')

      hasMore = body.has_more === true && !!body.next_cursor
      cursor = body.next_cursor || ''
      console.log('[qs/songList] has_more:', hasMore, 'next_cursor:', cursor.substring(0, 20))
    } while (hasMore)

    console.log('[qs/songList] 歌单加载完成, 总共:', allSongs.length, '首')
    return {
      list: allSongs,
      page: 1,
      limit: allSongs.length,
      total: total || allSongs.length,
      source: 'qs',
      info,
    }
  },

  getList() {
    assertQishuiEnabled('qs')
    return Promise.resolve({
      list: [],
      total: 0,
      page: 1,
      limit: 30,
      source: 'qs',
    })
  },

  getTags() {
    assertQishuiEnabled('qs')
    return Promise.resolve({
      tags: [],
      hotTag: [],
      source: 'qs',
    })
  },
}

// 汽水歌单搜索使用 Android 端点；返回结构与歌曲搜索一致，但实体字段为 playlist。
async function search(keyword, page = 1, limit = SEARCH_PAGE_SIZE) {
  assertQishuiEnabled('qs')
  const query = String(keyword || '').trim()
  if (!query) return { list: [], total: 0, limit, source: 'qs' }

  const params = new URLSearchParams({
    ...ANDROID_SEARCH_PARAMS,
    aid: '386088',
    q: query,
    cursor: String((Math.max(1, page) - 1) * SEARCH_PAGE_SIZE),
    count: String(SEARCH_PAGE_SIZE),
    _rticket: String(Date.now()),
  })
  const url = `https://api.qishui.com/luna/search/playlist?${params}`
  console.error('[QS Playlist Search] request', { keyword: query, page, limit, url })

  try {
    const { body, statusCode, headers } = await httpFetch(url, {
      method: 'get',
      headers: {
        'User-Agent': ANDROID_SEARCH_UA,
        'Content-Type': 'application/json; charset=UTF-8',
      },
    }).promise
    const bodyText = typeof body === 'string' ? body : JSON.stringify(body ?? '')
    console.error('[QS Playlist Search] response', {
      statusCode,
      bodyLength: bodyText.length,
      bodyKeys: body && typeof body === 'object' ? Object.keys(body) : [],
      contentLength: headers?.['content-length'] || '',
    })
    if (statusCode !== 200 || !body) throw new Error(`qs playlist search failed (${statusCode})`)

    const groups = Array.isArray(body.result_groups) ? body.result_groups : []
    const list = []
    for (const group of groups) {
      for (const item of group.data || []) {
        const playlist = item?.entity?.playlist
        if (!playlist?.id) continue
        const cover = playlist.url_cover?.urls?.[0] || ''
        const uri = playlist.url_cover?.uri || ''
        list.push({
          id: String(playlist.id),
          name: decodeName(playlist.title || playlist.public_title || ''),
          img: uri && !cover.includes(uri) ? `${cover}${uri}~c5_300x300.jpg` : cover,
          desc: decodeName(playlist.desc || ''),
          author: playlist.owner?.public_name || playlist.owner?.nickname || '',
          total: playlist.count_tracks || 0,
          source: 'qs',
        })
      }
    }
    console.error('[QS Playlist Search] result', { keyword: query, page, count: list.length })
    return {
      list,
      total: list.length,
      limit,
      page,
      source: 'qs',
    }
  } catch (error) {
    console.error('[QS Playlist Search] failed', {
      keyword: query,
      page,
      message: error?.message || String(error),
      stack: error?.stack,
    })
    return { list: [], total: 0, limit, page, source: 'qs' }
  }
}
