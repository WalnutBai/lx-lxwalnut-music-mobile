import { httpFetch } from '../../request'
import { sizeFormate, formatPlayTime } from '../../index'
import { toMD5, formatSingerName } from '../utils'

// 旧版 jadeite 签名接口仍被歌单搜索（songList.js）使用，保留导出。
export const createSignature = (time, str) => {
  const deviceId = '963B7AA0D21511ED807EE5846EC87D20'
  const signatureMd5 = '6cdc72a439cef99a3418d2a78aa28c73'
  const sign = toMD5(
    `${str}${signatureMd5}yyapp2d16148780a1dcc7408e06336b98cfd50${deviceId}${time}`
  )
  return { sign, deviceId }
}

// 咪咕旧版 searchAll 接口依赖固定签名，已失效。
// 这里改用瓜子音乐 3.0.4 内置基础插件（EM/1）使用的免签名接口：
//   GET https://pd.musicapp.migu.cn/MIGUM2.0/v1.0/content/search_all.do
// 服务端固定按 20 条/页返回，搜索开关通过 searchSwitch JSON 控制。
const SEARCH_URL = 'https://pd.musicapp.migu.cn/MIGUM2.0/v1.0/content/search_all.do'
const RESOURCE_URL = 'https://c.musicapp.migu.cn/MIGUM2.0/v1.0/content/resourceinfo.do'
const SEARCH_PAGE_SIZE = 20
const REQUEST_HEADERS = {
  Referer: 'https://music.migu.cn/',
  'User-Agent':
    'Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36',
}

const createSearchSwitch = () =>
  JSON.stringify({
    song: 1,
    album: 0,
    singer: 0,
    tagSong: 0,
    mvSong: 0,
    songlist: 0,
    bestShow: 0,
  })

const parseLengthSeconds = (length) => {
  if (typeof length !== 'string') return 0
  const parts = length.trim().split(':')
  if (parts.length < 2 || parts.length > 3) return 0
  let seconds = 0
  for (const part of parts) {
    const value = parseInt(part, 10)
    if (!Number.isFinite(value)) return 0
    seconds = seconds * 60 + value
  }
  return seconds
}

/**
 * 搜索结果本身不带时长，按瓜子音乐同样做法批量补一次 resourceinfo。
 * 失败不影响搜索结果，仅 interval 为空。
 */
const getDurations = async (ids) => {
  const durations = new Map()
  const uniqueIds = [...new Set(ids.filter(Boolean))]
  const tasks = []
  while (uniqueIds.length) {
    const chunk = uniqueIds.splice(0, 100)
    tasks.push(
      httpFetch(RESOURCE_URL, {
        method: 'POST',
        form: {
          resourceId: chunk.join('|'),
          resourceType: 2,
        },
        headers: REQUEST_HEADERS,
        timeout: 15000,
      })
        .promise.then(({ body }) => {
          if (!body || body.code !== '000000') return
          for (const item of body.resource ?? []) {
            const songId = String(item?.songId ?? '')
            const seconds = parseLengthSeconds(item?.length)
            if (songId && seconds) durations.set(songId, seconds)
          }
        })
        .catch(() => {})
    )
  }
  await Promise.all(tasks)
  return durations
}

const pickImage = (item) => {
  const images = Array.isArray(item?.imgItems) ? item.imgItems : []
  let best = null
  let bestSize = -1
  for (const image of images) {
    const url = image?.imgOri || image?.img || image?.webpImg
    if (!url) continue
    const size = parseInt(image?.imgSizeType, 10) || 0
    if (size >= bestSize) {
      best = url
      bestSize = size
    }
  }
  if (!best) return null
  return best.startsWith('/data/') ? `https://d.musicapp.migu.cn${best}` : best
}

const pickSize = (format) =>
  sizeFormate(format?.androidSize ?? format?.size ?? format?.isize ?? format?.iosSize ?? 0)

export default {
  limit: SEARCH_PAGE_SIZE,
  total: 0,
  page: 0,
  allPage: 1,

  musicSearch(str, page) {
    return httpFetch(SEARCH_URL, {
      params: {
        ua: 'Android_migu',
        version: '5.0.1',
        text: str,
        pageNo: page,
        pageSize: SEARCH_PAGE_SIZE,
        searchSwitch: createSearchSwitch(),
      },
      headers: REQUEST_HEADERS,
      timeout: 15000,
    }).promise
  },

  filterData(rawData, durations = new Map()) {
    const list = []
    const ids = new Set()

    for (const data of Array.isArray(rawData) ? rawData : []) {
      const songId = String(data?.id ?? data?.songId ?? '')
      const copyrightId = String(data?.copyrightId ?? '')
      if (!songId || ids.has(copyrightId || songId)) continue
      ids.add(copyrightId || songId)

      const types = []
      const _types = {}
      const formats = Array.isArray(data.newRateFormats)
        ? data.newRateFormats
        : Array.isArray(data.rateFormats)
          ? data.rateFormats
          : []
      for (const format of formats) {
        const size = pickSize(format)
        switch (format.formatType) {
          case 'PQ':
            types.push({ type: '128k', size })
            _types['128k'] = { size }
            break
          case 'HQ':
            types.push({ type: '320k', size })
            _types['320k'] = { size }
            break
          case 'SQ':
            types.push({ type: 'flac', size })
            _types.flac = { size }
            break
          case 'ZQ':
          case 'ZQ24':
            types.push({ type: 'hires', size })
            _types.hires = { size }
            break
        }
      }

      const album = Array.isArray(data.albums) ? data.albums[0] : null
      const seconds = durations.get(songId)

      list.push({
        singer: formatSingerName(data.singers),
        name: data.name,
        albumName: album?.name ?? '',
        albumId: album?.id ?? '',
        songmid: songId,
        copyrightId,
        source: 'mg',
        interval: seconds ? formatPlayTime(seconds) : null,
        img: pickImage(data),
        lrc: null,
        lrcUrl: data.lyricUrl,
        mrcUrl: data.mrcurl,
        trcUrl: data.trcUrl,
        types,
        _types,
        typeUrl: {},
      })
    }
    return list
  },

  search(str, page = 1, limit, retryNum = 0) {
    if (++retryNum > 3) return Promise.reject(new Error('try max num'))
    if (limit == null) limit = this.limit
    return this.musicSearch(str, page).then(async ({ body, statusCode }) => {
      if (statusCode !== 200 || !body || body.code !== '000000')
        return Promise.reject(new Error(body?.info ?? '搜索失败'))
      const songResultData = body.songResultData || { result: [], totalCount: 0 }
      const rows = Array.isArray(songResultData.result) ? songResultData.result : []
      const durations = await getDurations(rows.map((item) => String(item?.id ?? '')))
      const list = this.filterData(rows, durations)

      this.total = parseInt(songResultData.totalCount) || 0
      this.page = page
      this.allPage = Math.ceil(this.total / SEARCH_PAGE_SIZE)

      return {
        list,
        allPage: this.allPage,
        limit: SEARCH_PAGE_SIZE,
        total: this.total,
        source: 'mg',
        page,
      }
    })
  },
}
