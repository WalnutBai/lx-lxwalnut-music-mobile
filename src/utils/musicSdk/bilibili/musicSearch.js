import { httpFetch } from '../../request'
import { searchLog } from '@/utils/searchLog'

const log = searchLog

const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/121.0.0.0 Safari/537.36'
const headers = {
  'user-agent': UA,
  accept: '*/*',
  'accept-language': 'zh-CN,zh;q=0.9,en;q=0.8,en-GB;q=0.7,en-US;q=0.6',
}

const searchHeaders = {
  'user-agent': UA,
  accept: 'application/json, text/plain, */*',
  origin: 'https://search.bilibili.com',
  'sec-fetch-site': 'same-site',
  'sec-fetch-mode': 'cors',
  'sec-fetch-dest': 'empty',
  referer: 'https://search.bilibili.com/',
  'accept-language': 'zh-CN,zh;q=0.9,en;q=0.8,en-GB;q=0.7,en-US;q=0.6',
}

let cookie = null
async function getCookie() {
  if (!cookie) {
    try {
      const requestObj = httpFetch('https://api.bilibili.com/x/frontend/finger/spi', {
        headers: { 'User-Agent': UA },
      })
      const { body } = await requestObj.promise
      cookie = body?.data
    } catch {
      log.warn(
        `cookie_fetch_failed source=bilibili stage=get_cookie reason=network fallback=empty_cookie`
      )
      cookie = { b_3: '', b_4: '' }
    }
  }
  return cookie
}

function getCookieString() {
  if (!cookie) return ''
  const cookieStr = `buvid3=${cookie.b_3};buvid4=${cookie.b_4}`
  return cookieStr
}

function durationToSec(duration) {
  if (typeof duration === 'number') {
    return duration
  }
  if (typeof duration === 'string') {
    const dur = duration.split(':')
    return dur.reduce(function (prev, curr) {
      return 60 * prev + +curr
    }, 0)
  }
  return 0
}

function formatPlayTime(seconds) {
  const mins = Math.floor(seconds / 60)
  const secs = seconds % 60
  return `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`
}

function generateSongId(bvid, aid) {
  const hash = bvid ? bvid : aid
  return `bilibili_${hash}`
}

function generateAlbumId(album) {
  if (!album) return ''
  return `album_bilibili_${album}`
}

function decodeHtmlEntities(str) {
  if (!str) return str
  const entities = {
    '&amp;': '&',
    '&lt;': '<',
    '&gt;': '>',
    '&quot;': '"',
    '&#39;': "'",
    '&#x27;': "'",
    '&#x2F;': '/',
  }
  return str.replace(/&[#\w]+;/g, (match) => entities[match] || match)
}

function formatMedia(result) {
  const title = decodeHtmlEntities(result.title?.replace(/(\<em(.*?)\>)|(\<\/em\>)/g, '') || '')
  return {
    id: result.cid ?? result.bvid ?? result.aid,
    aid: result.aid,
    bvid: result.bvid,
    cid: result.cid,
    artist: result.author ?? result.owner?.name,
    title,
    album: result.bvid ?? result.aid,
    pic: result.pic?.startsWith('//') ? `http:${result.pic}` : result.pic,
    duration: durationToSec(result.duration),
    tags: result.tag?.split(','),
    play: result.play,
    view: result.view,
    like: result.like,
    pubdate: result.pubdate,
  }
}

async function getVideoDetail(bvid, aid) {
  const params = bvid ? { bvid } : { aid }
  try {
    const requestObj = httpFetch('https://api.bilibili.com/x/web-interface/view', {
      headers,
      params,
    })
    const { body } = await requestObj.promise
    const data = typeof body === 'string' ? JSON.parse(body) : body
    return data
  } catch {
    log.error(`video_detail_failed source=bilibili stage=fetch reason=network`)
    return null
  }
}

const musicSearchModule = {
  limit: 30,
  total: 0,
  page: 0,
  allPage: 1,

  async handleResult(searchResults, page, limit, total = 0, numPages = 0) {
    const sortedResults = searchResults
    this.total = total || sortedResults.length
    this.allPage = numPages || Math.ceil(this.total / limit)
    this.page = page

    const videoDetails = await Promise.all(
      sortedResults.map((item) => {
        if (!item.bvid && !item.aid) return Promise.resolve(null)
        return getVideoDetail(item.bvid, item.aid).catch(() => null)
      })
    )

    return sortedResults.map((item, i) => {
      const data = videoDetails[i]?.data
      const pages = Array.isArray(data?.pages) && data.pages.length ? data.pages : []
      const firstPageDuration = pages[0]?.duration || data?.duration || item.duration || 0
      const firstPageCid = data?.cid || pages[0]?.cid || item.cid
      const pageCount = pages.length || 1
      const duration =
        pages.length > 1
          ? pages.reduce((sum, part) => sum + (Number(part.duration) || 0), 0)
          : firstPageDuration

      return {
        name: item.title || '未知歌曲',
        singer: item.artist || '未知歌手',
        source: 'bilibili',
        songmid: generateSongId(item.bvid, item.aid),
        albumId: generateAlbumId(item.bvid || item.aid),
        interval: formatPlayTime(duration),
        albumName: pageCount > 1 ? `${pageCount}P` : item.album || '',
        lrc: null,
        img: item.pic,
        otherSource: null,
        types: [{ type: '192k', size: 'UNKNOWN' }],
        _types: { '192k': { size: 'UNKNOWN' } },
        typeUrl: {},
        meta: {
          qualitys: [{ type: '192k', size: 'UNKNOWN' }],
          _qualitys: { '192k': { size: 'UNKNOWN' } },
        },
        _bilibiliData: {
          bvid: item.bvid,
          aid: item.aid,
          cid: firstPageCid,
          pageCount,
        },
      }
    })
  },

  async search(keyword, page = 1, limit, retryNum = 0) {
    if (retryNum > 2) {
      log.error(
        `request_failed source=bilibili keyword="${keyword}" page=${page} stage=retry_exhausted reason=network`
      )
      return Promise.reject(new Error('搜索失败，请稍后重试'))
    }

    if (limit == null) limit = this.limit

    try {
      await getCookie()

      const params = {
        context: '',
        page,
        order: '',
        page_size: limit,
        keyword,
        duration: '',
        tids_1: '',
        tids_2: '',
        __refresh__: true,
        _extra: '',
        highlight: 1,
        single_column: 0,
        platform: 'pc',
        from_source: '',
        search_type: 'video',
        dynamic_offset: 0,
      }
      const requestHeaders = { ...searchHeaders, cookie: getCookieString() }

      const requestObj = httpFetch('https://api.bilibili.com/x/web-interface/search/type', {
        headers: requestHeaders,
        params,
      })

      const response = await requestObj.promise

      let data = response.body

      if (typeof data === 'string') {
        try {
          data = JSON.parse(data)
        } catch {
          log.error(`parse_failed source=bilibili stage=json_parse reason=parse_failed`)
          return Promise.resolve({ list: [], allPage: 0, total: 0, limit, source: 'bilibili' })
        }
      }

      if (data.code !== 0 && data.code !== undefined) {
        log.error(
          `request_failed source=bilibili stage=api_response code=${data.code} reason=unknown`
        )
        return Promise.resolve({ list: [], allPage: 0, total: 0, limit, source: 'bilibili' })
      }

      if (!data?.data?.result) {
        return Promise.resolve({ list: [], allPage: 0, total: 0, limit, source: 'bilibili' })
      }

      let searchResults
      try {
        searchResults = data.data.result.map(formatMedia)
      } catch {
        log.error(`parse_failed source=bilibili stage=format_media reason=parse_failed`)
        return Promise.resolve({ list: [], allPage: 0, total: 0, limit, source: 'bilibili' })
      }

      let list
      try {
        list = await this.handleResult(
          searchResults,
          page,
          limit,
          data.data.numResults,
          data.data.numPages
        )
      } catch {
        log.error(`parse_failed source=bilibili stage=handle_result reason=parse_failed`)
        return Promise.resolve({ list: [], allPage: 0, total: 0, limit, source: 'bilibili' })
      }

      const result = {
        list,
        allPage: this.allPage,
        total: this.total,
        limit,
        source: 'bilibili',
      }
      return Promise.resolve(result)
    } catch (error) {
      log.error(`request_failed source=bilibili keyword="${keyword}" page=${page} reason=unknown`)
      if (
        error.message?.includes('ECONNREFUSED') ||
        error.message?.includes('ETIMEDOUT') ||
        error.message?.includes('Network')
      ) {
        log.warn(
          `request_retry source=bilibili keyword="${keyword}" page=${page} attempt=${retryNum + 1} reason=network`
        )
        return this.search(keyword, page, limit, retryNum + 1)
      }
      return Promise.resolve({ list: [], allPage: 0, total: 0, limit, source: 'bilibili' })
    }
  },
}

export default musicSearchModule
