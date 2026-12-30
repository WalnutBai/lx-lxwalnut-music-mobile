import { httpFetch } from '../../request'
import { formatPlayTime } from '../../index'
import { simplify } from '@/utils/simplify-chinese-main'
import { searchLog } from '@/utils/log'
import { resolveUserApiAdapter, waitUserApiSourceReady } from '@/core/userApi'

const log = searchLog

const SEARCH_URL = 'https://cache.api.joox.com/openjoox/v3/search'

// 网页端 UA + 印尼区 cookie：搜索接口对匿名请求会按地区返回不同结果，
// 这组值是抓包验证过能稳定出结果的一套。
const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/139.0.0.0 Safari/537.36'
const COOKIE = 'wmid=142420656; user_type=1; country=id; session_key=2a5d97d05dc8fe238150184eaf3519ad;'

const headers = {
  'User-Agent': UA,
  Cookie: COOKIE,
  'X-Forwarded-For': '36.73.34.109',
  Accept: '*/*',
}

const PAGE_SIZE = 30

// JOOX 的取流接口按文件名区分档位（见 musicDetail.js 的 QUALITY_FILE_PREFIX），
// 搜索接口本身不返回逐首音质。实测这三档对绝大多数歌曲都存在；
// 个别歌曲缺 flac 时取流会失败并自动回退低档，不会卡死播放。
const BUILTIN_QUALITYS = ['flac', '320k', '128k']

/**
 * 取最高清晰度封面。
 *
 * images 形如 [{width:1000,...},{width:300,...},{width:100,...}]，顺序不固定，
 * 所以按 width 取最大的一张，而不是取第一张（第一张可能是 300 的小图）。
 */
const pickCover = (images) => {
  if (!Array.isArray(images) || !images.length) return ''
  let best = null
  let bestWidth = -1
  for (const img of images) {
    const url = typeof img?.url === 'string' ? img.url : ''
    if (!url) continue
    const width = Number(img?.width) || 0
    if (width > bestWidth) {
      bestWidth = width
      best = url
    }
  }
  return best ?? ''
}

export default {
  limit: PAGE_SIZE,
  total: 0,
  page: 0,
  allPage: 1,

  musicSearch(str, page, limit) {
    return httpFetch(SEARCH_URL, {
      headers,
      params: {
        country: 'sg',
        lang: 'zh_cn',
        keyword: str,
      },
      timeout: 20000,
    }).promise.then(({ body }) => {
      const data = typeof body === 'string' ? JSON.parse(body) : body
      if (data?.error_code) throw new Error(`JOOX 搜索失败(${data.error_code})`)
      return data
    })
  },

  filterData(rawData) {
    const list = []
    const ids = new Set()
    const sections = Array.isArray(rawData?.section_list) ? rawData.section_list : []

    for (const section of sections) {
      for (const item of section?.item_list ?? []) {
        for (const song of item?.song ?? []) {
          const info = song?.song_info
          const id = info?.id
          if (!id || ids.has(id)) continue
          ids.add(id)

          const artists = Array.isArray(info.artist_list) ? info.artist_list : []
          const duration = Number(info.play_duration)
          const types = BUILTIN_QUALITYS.map((type) => ({ type, size: null }))
          const _types = Object.fromEntries(BUILTIN_QUALITYS.map((type) => [type, { size: null }]))

          list.push({
            // JOOX 是繁体音源，歌名/歌手/专辑统一转简体展示
            singer: simplify(artists.map((artist) => artist?.name ?? '').filter(Boolean).join('、')),
            name: simplify(typeof info.name === 'string' ? info.name : ''),
            albumName: simplify(typeof info.album_name === 'string' ? info.album_name : ''),
            songmid: id,
            source: 'joox',
            interval: formatPlayTime(Number.isFinite(duration) ? duration : 0),
            img: pickCover(info.images),
            lrc: null,
            types,
            _types,
            typeUrl: {},
            meta: {
              songId: id,
              albumId: info.album_id ?? '',
              albumName: simplify(typeof info.album_name === 'string' ? info.album_name : ''),
              picUrl: pickCover(info.images),
              qualitys: types,
              _qualitys: _types,
            },
          })
        }
      }
    }

    return list
  },

  async search(str, page = 1, limit = PAGE_SIZE) {
    const configured = resolveUserApiAdapter('joox')
    if (/^user_api/.test(configured.id)) {
      try {
        await waitUserApiSourceReady('joox')
        const adapter = resolveUserApiAdapter('joox').adapter
        if (adapter?.search) {
          const result = await adapter.search({ keyword: str, page, limit }).promise
          const rows = Array.isArray(result) ? result : result?.list
          if (Array.isArray(rows) && rows.length) {
            const list = rows
              .filter((item) => item && (item.songmid || item.meta?.songId || item.id) && item.name)
              .map((item) => ({
                ...item,
                source: 'joox',
                songmid: String(item.songmid || item.meta?.songId || item.id).replace(/^joox_/, ''),
                interval: item.interval || formatPlayTime(Number(item.duration) || 0),
                types:
                  item.types ||
                  item.meta?.qualitys ||
                  BUILTIN_QUALITYS.map((type) => ({ type, size: null })),
                _types:
                  item._types ||
                  item.meta?._qualitys ||
                  Object.fromEntries(BUILTIN_QUALITYS.map((type) => [type, { size: null }])),
              }))
            if (list.length) {
              return {
                list,
                allPage: Number(result?.allPage) || 1,
                limit: Number(result?.limit) || limit,
                total: Number(result?.total) || list.length,
                source: 'joox',
              }
            }
          }
        }
        log.warn('source=joox stage=plugin_search reason=empty_or_unsupported action=builtin')
      } catch (err) {
        log.warn(`source=joox stage=plugin_search reason=${err?.message || 'unknown'} action=builtin`)
      }
    }

    // 内置接口不支持翻页；插件有自己的分页时，上面的调用仍会正常执行。
    if (page > 1) {
      return { list: [], allPage: 1, limit: PAGE_SIZE, total: 0, source: 'joox' }
    }

    try {
      const result = await this.musicSearch(str, page, PAGE_SIZE)
      const list = this.filterData(result)
      this.page = 1
      this.total = list.length
      this.allPage = 1
      log.info(`search_done source=joox keyword="${str}" count=${list.length}`)
      return { list, allPage: 1, limit: PAGE_SIZE, total: list.length, source: 'joox' }
    } catch (err) {
      log.error(`request_failed source=joox stage=search reason=${err?.message || 'unknown'}`)
      throw err
    }
  },
}
